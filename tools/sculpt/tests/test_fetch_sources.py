import tempfile
import unittest
from pathlib import Path
from unittest import mock

import fetch_sources
from carving import config


class FetchSourcesTest(unittest.TestCase):
    def test_explains_where_to_get_a_missing_manual_source(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            with (
                mock.patch.object(config, "SOURCES_DIR", Path(directory)),
                mock.patch.object(fetch_sources, "fetch") as fetch,
                self.assertLogs("fetch_sources", "ERROR") as logs,
            ):
                self.assertEqual(fetch_sources.main(["bust-forward"]), 1)
        manual = [line for line in logs.output if "signed in" in line]
        self.assertTrue(any("david-01" in line and "myminifactory" in line for line in manual))
        # Sources that can be downloaded still are; only the manual ones are left to the user.
        downloaded = {call.args[0] for call in fetch.call_args_list}
        self.assertTrue(any("zenodo.org" in url for url in downloaded))
        self.assertFalse(any("sketchfab.com" in url for url in downloaded))


if __name__ == "__main__":
    unittest.main()
