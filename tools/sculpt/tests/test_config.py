import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

from carving import config


class LoadFamilyTest(unittest.TestCase):
    def test_loads_the_bust_forward_family(self) -> None:
        family = config.load_family("bust-forward")
        self.assertEqual(family.pack_id, "photoreal-marble")
        self.assertEqual(family.stages, 36)
        self.assertTrue(all(statue.credit["license"] for statue in family.statues))

    def test_shared_stages_match_the_style_pack_resolver(self) -> None:
        family = config.load_family("bust-forward")
        # branchAt 0.3 × 36 stages = 10.8, so stages 0–10 are shared, as in style-packs.
        self.assertTrue(family.is_shared(10))
        self.assertFalse(family.is_shared(11))
        self.assertEqual(family.first_statue_stage, 11)
        self.assertAlmostEqual(family.branch_progress, 11 / 35)

    def test_sway_angles_and_finish_stages(self) -> None:
        family = config.load_family("bust-forward")
        self.assertEqual(family.angles, (-16, -8, 0, 8, 16))
        self.assertEqual(family.finish_from, 26)
        self.assertFalse(config.has_finishes(family, 25))
        self.assertTrue(config.has_finishes(family, 26))
        self.assertTrue(config.has_finishes(family, 35))
        self.assertFalse(config.has_finishes(family, 5))

    def test_rejects_angles_without_the_front_view(self) -> None:
        data = json.loads((config.FAMILIES_DIR / "bust-forward.json").read_text(encoding="utf-8"))
        data["pack"]["angles"] = [-8, 8]
        with tempfile.TemporaryDirectory() as directory:
            Path(directory, "no-front.json").write_text(json.dumps(data), encoding="utf-8")
            with mock.patch.object(config, "FAMILIES_DIR", Path(directory)):
                with self.assertRaisesRegex(config.ConfigError, "include 0"):
                    config.load_family("no-front")

    def test_unknown_family_lists_the_known_ones(self) -> None:
        with self.assertRaisesRegex(config.ConfigError, "Known families: bust-forward"):
            config.load_family("reliefs")

    def test_rejects_a_statue_without_a_license(self) -> None:
        data = json.loads((config.FAMILIES_DIR / "bust-forward.json").read_text(encoding="utf-8"))
        data["statues"][0]["credit"]["license"] = ""
        with tempfile.TemporaryDirectory() as directory:
            Path(directory, "unlicensed.json").write_text(json.dumps(data), encoding="utf-8")
            with mock.patch.object(config, "FAMILIES_DIR", Path(directory)):
                with self.assertRaisesRegex(config.ConfigError, "no recorded license"):
                    config.load_family("unlicensed")

    def _load_variant(self, name: str, change) -> config.Family:
        data = json.loads((config.FAMILIES_DIR / "bust-forward.json").read_text(encoding="utf-8"))
        change(data)
        with tempfile.TemporaryDirectory() as directory:
            Path(directory, f"{name}.json").write_text(json.dumps(data), encoding="utf-8")
            with mock.patch.object(config, "FAMILIES_DIR", Path(directory)):
                return config.load_family(name)

    def test_reads_crop_upright_styles_and_release_layout(self) -> None:
        family = config.load_family("bust-forward")
        self.assertEqual(family.release_layout, "per-statue")
        zeus = next(statue for statue in family.statues if statue.id == "zeus-01")
        self.assertEqual((zeus.keep_top, zeus.keep_half_width), (0.3, 0.13))
        self.assertEqual(zeus.from_year, 2027)
        self.assertEqual(zeus.styles, ("sprinter",))
        laocoon = family.statues[0]
        self.assertEqual(
            (laocoon.keep_top, laocoon.upright_degrees, laocoon.from_year), (1, 0, None)
        )

    def test_rejects_a_crop_outside_zero_to_one(self) -> None:
        def crop_everything(data: dict) -> None:
            data["statues"][0]["keepTop"] = 0

        with self.assertRaisesRegex(config.ConfigError, "keepTop"):
            self._load_variant("crop", crop_everything)

    def test_rejects_a_side_crop_above_one(self) -> None:
        def widen(data: dict) -> None:
            data["statues"][0]["keepHalfWidth"] = 1.5

        with self.assertRaisesRegex(config.ConfigError, "keepHalfWidth"):
            self._load_variant("wide", widen)

    def test_rejects_an_unsupported_mesh_format(self) -> None:
        def use_blend(data: dict) -> None:
            data["statues"][0]["source"]["file"] = "laocoon-01/scan.blend"

        with self.assertRaisesRegex(config.ConfigError, "must be one of"):
            self._load_variant("blend", use_blend)

    def test_rejects_duplicate_statue_ids(self) -> None:
        def duplicate(data: dict) -> None:
            data["statues"].append(data["statues"][0])

        with self.assertRaisesRegex(config.ConfigError, "more than once"):
            self._load_variant("duplicate", duplicate)

    def test_rejects_an_unknown_release_layout(self) -> None:
        def per_theme(data: dict) -> None:
            data["pack"]["releaseLayout"] = "per-theme"

        with self.assertRaisesRegex(config.ConfigError, "releaseLayout"):
            self._load_variant("layout", per_theme)


class SourceTest(unittest.TestCase):
    def test_unpacks_the_mesh_from_nested_archives(self) -> None:
        inner = io.BytesIO()
        with zipfile.ZipFile(inner, "w") as archive:
            archive.writestr("bust.obj", "v 0 0 0\n")
        with tempfile.TemporaryDirectory() as directory:
            outer = Path(directory, "bust", "download.zip")
            outer.parent.mkdir()
            with zipfile.ZipFile(outer, "w") as archive:
                archive.writestr("source/inner.zip", inner.getvalue())
            with mock.patch.object(config, "SOURCES_DIR", Path(directory)):
                source = config.Source(
                    file="bust/download.zip",
                    url="https://example.com",
                    sha256="0" * 64,
                    extract=("source/inner.zip", "bust.obj"),
                )
                mesh = source.mesh_path()
                self.assertEqual(mesh, Path(directory, "bust", "extracted", "bust.obj"))
                self.assertEqual(mesh.read_text(), "v 0 0 0\n")

    def test_a_plain_source_is_its_own_mesh(self) -> None:
        source = config.Source(file="a/b.glb", url="https://example.com", sha256="0" * 64)
        self.assertEqual(source.mesh_path(), config.SOURCES_DIR / "a" / "b.glb")


if __name__ == "__main__":
    unittest.main()
