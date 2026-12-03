import json
import tempfile
import unittest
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


if __name__ == "__main__":
    unittest.main()
