"""Blender scene setup: importing busts, marble materials, studio lighting, camera and export."""

from __future__ import annotations

import logging
import math
from dataclasses import dataclass
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

from .config import Statue

log = logging.getLogger(__name__)

#: Busts are scaled to this height, in Blender units, so lighting works for any scan.
TARGET_HEIGHT = 1.0
#: The camera looks along +Y, so a bust's chosen front must point along -Y.
FRONT_ANGLE_RADIANS = -math.pi / 2
LENS_MM = 85.0
SENSOR_MM = 36.0
#: How much of the frame height the block and plinth fill.
FRAME_FILL = 0.78
PLINTH_HEIGHT = 0.07
PLINTH_OVERHANG = 0.12
MAX_FRAME_BYTES = 150 * 1024
WEBP_QUALITIES = (88, 80, 72, 64, 56)

#: Background colours match the SVG caption strip in packages/render (sRGB hex).
THEMES: dict[str, dict[str, str]] = {
    "light": {"background": "#efece6", "plinth": "#cdc7bd"},
    "dark": {"background": "#15171b", "plinth": "#34373d"},
}


@dataclass(frozen=True)
class Surface:
    """How worked a marble surface is: from fresh chisel marks to a polished sheen."""

    roughness: float
    #: Strength of the chisel-tooth bump; 0 for a smooth surface.
    bump_strength: float
    #: Noise scale of the tooth marks; lower means bigger, coarser marks.
    tooth_scale: float = 90.0
    bump_distance: float = 0.004
    #: Weight of claw-chisel striations added to the bump.
    claw: float = 0.0
    #: Multiplies the marble colour; unpolished stone reads warmer and duller.
    tint: tuple[float, float, float] = (1.0, 1.0, 1.0)


SURFACES: dict[str, Surface] = {
    "block": Surface(roughness=0.72, bump_strength=0.45),
    "carving": Surface(roughness=0.6, bump_strength=0.3),
    "rough": Surface(
        roughness=0.92,
        bump_strength=0.9,
        tooth_scale=45.0,
        bump_distance=0.008,
        claw=0.6,
        tint=(0.96, 0.92, 0.85),
    ),
    "worked": Surface(roughness=0.4, bump_strength=0.12),
    "polished": Surface(roughness=0.14, bump_strength=0.0),
}


def srgb_to_linear(hex_colour: str) -> tuple[float, float, float, float]:
    channels = [int(hex_colour[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
    return (*linear, 1.0)


def reset_scene(frame_size: tuple[int, int], samples: int) -> bpy.types.Scene:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.render.resolution_x, scene.render.resolution_y = frame_size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.seed = 0
    scene.cycles.use_animated_seed = False
    _use_gpu_if_available(scene)
    return scene


def _use_gpu_if_available(scene: bpy.types.Scene) -> None:
    preferences = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            preferences.compute_device_type = backend
        except TypeError:
            continue
        preferences.get_devices()
        devices = [d for d in preferences.devices if d.type == backend]
        if devices:
            for device in devices:
                device.use = True
            scene.cycles.device = "GPU"
            log.info("Rendering on %s: %s", backend, ", ".join(d.name for d in devices))
            return
    log.info("No GPU found; rendering on the CPU")


def _import_mesh_file(path: Path) -> None:
    suffix = path.suffix.lower()
    if suffix in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(path))
    elif suffix == ".stl":
        bpy.ops.wm.stl_import(filepath=str(path))
    elif suffix == ".obj":
        bpy.ops.wm.obj_import(filepath=str(path))
    else:
        raise RuntimeError(f"Can't import {path}: unsupported mesh format")


#: The top of a statue (this fraction of its height) that locates the head's vertical axis.
HEAD_FRACTION = 0.06
#: How close to a cut plane (as a fraction of the height) a vertex counts as on the cut.
CUT_TOLERANCE = 1e-5


def _crop(bm: bmesh.types.BMesh, keep_top: float, keep_half_width: float) -> None:
    """Crops a statue to a bust and caps the cuts, so it stays a closed surface for the
    distance field. Keeps the top `keep_top` of the height and,
    if `keep_half_width` < 1, a square column around the head that far from its axis
    (as a fraction of the height), which trims outstretched arms."""
    low = min(v.co.z for v in bm.verts)
    high = max(v.co.z for v in bm.verts)
    height = high - low
    # The median ignores a raised hand that reaches the height of the head.
    head = np.array([v.co[:2] for v in bm.verts if v.co.z > high - HEAD_FRACTION * height])
    axis_x, axis_y = np.median(head, axis=0)
    half = keep_half_width * height
    planes = [((0, 0, high - keep_top * height), (0, 0, -1))]
    if keep_half_width < 1:
        planes += [
            ((axis_x - half, 0, 0), (-1, 0, 0)),
            ((axis_x + half, 0, 0), (1, 0, 0)),
            ((0, axis_y - half, 0), (0, -1, 0)),
            ((0, axis_y + half, 0), (0, 1, 0)),
        ]
    for point, outward in planes:
        geometry = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(
            bm, geom=geometry, plane_co=point, plane_no=outward, clear_outer=True
        )
    # Cap only the cuts: filling the scan's own holes this way makes large flat fans.
    tolerance = CUT_TOLERANCE * height

    def on_a_cut(co: Vector) -> bool:
        return any(
            abs((co - Vector(point)).dot(Vector(normal))) < tolerance for point, normal in planes
        )

    cut_edges = [
        edge
        for edge in bm.edges
        if edge.is_boundary and all(on_a_cut(vertex.co) for vertex in edge.verts)
    ]
    bmesh.ops.holes_fill(bm, edges=cut_edges, sides=0)


def import_bust(statue: Statue) -> tuple[np.ndarray, np.ndarray]:
    """Imports a scan and normalizes it: stood upright and cropped if configured, chosen
    front facing the camera, fixed height, centred on the origin, standing on z = 0.
    Returns (vertices, triangles)."""
    before = set(bpy.data.objects)
    _import_mesh_file(statue.source.mesh_path())
    meshes = [o for o in set(bpy.data.objects) - before if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"{statue.source.path} contains no mesh")
    bm = bmesh.new()
    for obj in meshes:
        part = obj.data.copy()
        part.transform(obj.matrix_world)
        bm.from_mesh(part)
        bpy.data.meshes.remove(part)
    for obj in set(bpy.data.objects) - before:
        bpy.data.objects.remove(obj, do_unlink=True)

    if statue.upright_degrees:
        bmesh.ops.rotate(
            bm, verts=bm.verts, matrix=Matrix.Rotation(math.radians(statue.upright_degrees), 3, "X")
        )
    if statue.keep_top < 1 or statue.keep_half_width < 1:
        _crop(bm, statue.keep_top, statue.keep_half_width)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    vertices = np.array([v.co[:] for v in bm.verts], np.float64)
    bm.verts.index_update()
    triangles = np.array([[v.index for v in face.verts] for face in bm.faces], np.int64)
    bm.free()

    view = math.radians(statue.present_yaw_degrees)
    turn = FRONT_ANGLE_RADIANS - math.atan2(math.cos(view), math.sin(view))
    rotation = np.array(Matrix.Rotation(turn, 3, "Z"))
    vertices = vertices @ rotation.T
    low, high = vertices.min(axis=0), vertices.max(axis=0)
    scale = TARGET_HEIGHT / (high[2] - low[2])
    vertices = (vertices - [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, low[2]]) * scale
    log.info("%s: %d triangles, normalized by %.4f", statue.id, len(triangles), scale)
    return vertices.astype(np.float32), triangles.astype(np.uint32)


def mesh_object(
    name: str, vertices: np.ndarray, triangles: np.ndarray, material: bpy.types.Material
) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices.tolist(), [], triangles.tolist())
    mesh.validate(clean_customdata=False)
    mesh.shade_smooth()
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def remove_object(obj: bpy.types.Object | None) -> None:
    if obj is not None:
        mesh = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh)


def marble_material(name: str, surface: str) -> bpy.types.Material:
    """Warm white marble with grey veining, subsurface scattering and a chisel-tooth bump."""
    finish = SURFACES[surface]
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    output = nodes.new("ShaderNodeOutputMaterial")
    shader = nodes.new("ShaderNodeBsdfPrincipled")
    coords = nodes.new("ShaderNodeTexCoord")

    veins = nodes.new("ShaderNodeTexNoise")
    veins.inputs["Scale"].default_value = 1.6
    veins.inputs["Detail"].default_value = 10.0
    veins.inputs["Roughness"].default_value = 0.62
    veins.inputs["Distortion"].default_value = 1.4
    ramp = nodes.new("ShaderNodeValToRGB")
    elements = ramp.color_ramp.elements
    elements[0].position, elements[0].color = 0.0, (0.86, 0.84, 0.8, 1)
    elements[1].position, elements[1].color = 1.0, (0.86, 0.84, 0.8, 1)
    for position, colour in (
        (0.47, (0.86, 0.84, 0.8, 1)),
        (0.495, (0.74, 0.73, 0.72, 1)),
        (0.5, (0.62, 0.62, 0.64, 1)),
        (0.505, (0.74, 0.73, 0.72, 1)),
        (0.53, (0.86, 0.84, 0.8, 1)),
    ):
        element = elements.new(position)
        element.color = colour

    links.new(coords.outputs["Object"], veins.inputs["Vector"])
    links.new(veins.outputs["Fac"], ramp.inputs["Fac"])
    colour = ramp.outputs["Color"]
    if finish.tint != (1.0, 1.0, 1.0):
        tint = nodes.new("ShaderNodeMix")
        tint.data_type = "RGBA"
        tint.blend_type = "MULTIPLY"
        tint.inputs["Factor"].default_value = 1.0
        tint.inputs["B"].default_value = (*finish.tint, 1.0)
        links.new(colour, tint.inputs["A"])
        colour = tint.outputs["Result"]
    links.new(colour, shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = finish.roughness
    shader.inputs["Subsurface Weight"].default_value = 0.3
    shader.inputs["Subsurface Radius"].default_value = (1.0, 0.8, 0.6)
    shader.inputs["Subsurface Scale"].default_value = 0.008

    if finish.bump_strength > 0:
        tooth = nodes.new("ShaderNodeTexNoise")
        tooth.inputs["Scale"].default_value = finish.tooth_scale
        tooth.inputs["Detail"].default_value = 4.0
        links.new(coords.outputs["Object"], tooth.inputs["Vector"])
        height = tooth.outputs["Fac"]
        if finish.claw > 0:
            # Parallel striations, like the marks a toothed claw chisel leaves.
            claw = nodes.new("ShaderNodeTexWave")
            claw.inputs["Scale"].default_value = 70.0
            claw.inputs["Distortion"].default_value = 3.0
            links.new(coords.outputs["Object"], claw.inputs["Vector"])
            blend = nodes.new("ShaderNodeMath")
            blend.operation = "MULTIPLY_ADD"
            links.new(claw.outputs["Fac"], blend.inputs[0])
            blend.inputs[1].default_value = finish.claw
            links.new(height, blend.inputs[2])
            height = blend.outputs["Value"]
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = finish.bump_strength
        bump.inputs["Distance"].default_value = finish.bump_distance
        links.new(height, bump.inputs["Height"])
        links.new(bump.outputs["Normal"], shader.inputs["Normal"])
    links.new(shader.outputs["BSDF"], output.inputs["Surface"])
    return material


def flat_material(name: str, hex_colour: str, roughness: float = 0.8) -> bpy.types.Material:
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = srgb_to_linear(hex_colour)
    shader.inputs["Roughness"].default_value = roughness
    return material


class Studio:
    """Fixed camera, lights, plinth and backdrop; only the theme changes between renders."""

    def __init__(
        self, scene: bpy.types.Scene, block_low: np.ndarray, block_high: np.ndarray
    ) -> None:
        self.scene = scene
        self._build_world()
        self._build_plinth(block_low, block_high)
        self._build_lights(block_high[2])
        self._build_camera(block_low, block_high)

    def _build_world(self) -> None:
        world = bpy.data.worlds.new("studio")
        world.use_nodes = True
        nodes, links = world.node_tree.nodes, world.node_tree.links
        nodes.clear()
        light_path = nodes.new("ShaderNodeLightPath")
        ambient = nodes.new("ShaderNodeBackground")
        ambient.inputs["Color"].default_value = (0.5, 0.5, 0.5, 1)
        ambient.inputs["Strength"].default_value = 0.25
        self._backdrop = nodes.new("ShaderNodeBackground")
        mix = nodes.new("ShaderNodeMixShader")
        output = nodes.new("ShaderNodeOutputWorld")
        # Camera rays see the exact theme colour; everything else sees a soft neutral fill.
        links.new(light_path.outputs["Is Camera Ray"], mix.inputs["Fac"])
        links.new(ambient.outputs["Background"], mix.inputs[1])
        links.new(self._backdrop.outputs["Background"], mix.inputs[2])
        links.new(mix.outputs["Shader"], output.inputs["Surface"])
        self.scene.world = world

    def _build_plinth(self, low: np.ndarray, high: np.ndarray) -> None:
        width = (high[0] - low[0]) + 2 * PLINTH_OVERHANG
        depth = (high[1] - low[1]) + 2 * PLINTH_OVERHANG
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, -PLINTH_HEIGHT / 2))
        plinth = bpy.context.active_object
        plinth.name = "plinth"
        plinth.scale = (width, depth, PLINTH_HEIGHT)
        self._plinth_materials = {
            theme: flat_material(f"plinth-{theme}", colours["plinth"])
            for theme, colours in THEMES.items()
        }
        plinth.data.materials.append(self._plinth_materials["light"])
        self._plinth = plinth

    def _build_lights(self, top: float) -> None:
        for name, location, energy, size in (
            ("key", (-1.3, -1.7, top * 1.9), 55.0, 1.2),
            ("fill", (1.7, -1.3, top * 0.8), 14.0, 1.6),
            ("rim", (0.9, 1.6, top * 1.6), 35.0, 0.8),
        ):
            light = bpy.data.lights.new(name, "AREA")
            light.energy = energy
            light.size = size
            obj = bpy.data.objects.new(name, light)
            obj.location = location
            obj.rotation_euler = (
                (Vector((0, 0, top * 0.5)) - Vector(location)).to_track_quat("-Z", "Y").to_euler()
            )
            self.scene.collection.objects.link(obj)

    def _build_camera(self, low: np.ndarray, high: np.ndarray) -> None:
        camera = bpy.data.cameras.new("camera")
        camera.lens = LENS_MM
        camera.sensor_width = SENSOR_MM
        obj = bpy.data.objects.new("camera", camera)
        self.scene.collection.objects.link(obj)
        self.scene.camera = obj
        visible_height = (high[2] - low[2]) + PLINTH_HEIGHT
        half_fov = math.atan((SENSOR_MM / 2) / LENS_MM)
        distance = (visible_height / FRAME_FILL / 2) / math.tan(half_fov)
        target = Vector((0, 0, (high[2] - PLINTH_HEIGHT) / 2))
        obj.location = target + Vector((0, -distance, distance * 0.08))
        obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()

    def use_theme(self, theme: str) -> None:
        self._backdrop.inputs["Color"].default_value = srgb_to_linear(THEMES[theme]["background"])
        self._plinth.data.materials[0] = self._plinth_materials[theme]


def render_frame(scene: bpy.types.Scene, webp_path: Path) -> int:
    """Renders the scene and saves it as a WebP within the size budget."""
    webp_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.render.render()
    result = bpy.data.images["Render Result"]
    settings = scene.render.image_settings
    settings.color_mode = "RGB"
    for quality in WEBP_QUALITIES:
        settings.file_format = "WEBP"
        settings.quality = quality
        result.save_render(filepath=str(webp_path), scene=scene)
        size = webp_path.stat().st_size
        if size <= MAX_FRAME_BYTES:
            break
    else:
        raise RuntimeError(f"{webp_path} is {size} bytes even at the lowest quality")
    return size


def set_turn(objects: list[bpy.types.Object | None], degrees: float) -> None:
    """Turns the bust and its leftover stone about the vertical axis; the plinth stays put."""
    for obj in objects:
        if obj is not None:
            obj.rotation_euler = (0.0, 0.0, math.radians(degrees))
