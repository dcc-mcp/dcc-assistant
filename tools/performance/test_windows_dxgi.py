"""Build the console-only fixture in an MSVC developer shell. Never probe a window."""

import io
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from tools.performance import read_frames, summarize


@unittest.skipUnless(
    os.name == "nt" and os.environ.get("INCLUDE") and shutil.which("cl.exe"),
    "requires a Windows MSVC developer shell",
)
class WindowsDxgiTests(unittest.TestCase):
    def test_synthetic_windows_through_existing_reader(self):
        source = Path(__file__).resolve().with_suffix(".cpp")
        with tempfile.TemporaryDirectory(dir=str(source.parent)) as build:
            exe = str(Path(build) / "test_windows_dxgi.exe")
            subprocess.run(
                [
                    "cl.exe",
                    "/nologo",
                    "/std:c++17",
                    "/permissive-",
                    "/EHsc",
                    "/W4",
                    "/WX",
                    "/MT",
                    str(source),
                    "/Fe:" + exe,
                    "/link",
                    "/SUBSYSTEM:CONSOLE",
                    "/INCREMENTAL:NO",
                ],
                cwd=build,
                env=dict(os.environ, TMP=build, TEMP=build),
                check=True,
                timeout=30,
            )
            for mode in ("regular", "drop", "stall"):
                with self.subTest(mode=mode):
                    csv = subprocess.check_output(
                        [exe, mode], cwd=build, timeout=5, text=True, encoding="ascii"
                    )
                    lines = csv.splitlines()
                    self.assertEqual(lines[0], "source,visibility,event,frame_ms")
                    if mode == "drop":
                        self.assertEqual(lines[6], "display,visible,dropped,")
                    for row in lines[1:]:
                        self.assertRegex(
                            row, r"^display,visible,(dropped,|interval,[\d.]+)$"
                        )
                    sample = read_frames(
                        io.StringIO(csv), host="maya", surface="host", source="display"
                    )
                    report = summarize(sample, 60)
                    self.assertEqual(
                        report["status"], "pass" if mode == "regular" else "fail"
                    )
                    self.assertEqual(report["dropped"], int(mode == "drop"))
                    visible = report["by_visibility"]["visible"]
                    self.assertEqual(visible["intervals"], 310)
                    self.assertAlmostEqual(
                        visible["max_ms"], 50 if mode == "stall" else 1000 / 60
                    )
                    if mode == "drop":
                        self.assertEqual(report["targets"]["60"]["misses"], ["dropped"])
