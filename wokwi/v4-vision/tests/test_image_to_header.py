import importlib.util
import tempfile
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parents[1] / "tools" / "image_to_header.py"
SPEC = importlib.util.spec_from_file_location("image_to_header", MODULE_PATH)
image_to_header = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(image_to_header)


class PpmConversionTests(unittest.TestCase):
    def test_reads_ppm_and_resizes_rgb_pixels(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "image.ppm"
            source.write_bytes(b"P6\n2 1\n255\n" + bytes([255, 0, 0, 0, 255, 0]))
            width, height, pixels = image_to_header.read_ppm(source)
            resized = image_to_header.resize_nearest(width, height, pixels, 1, 1)
            self.assertEqual(resized, bytes([255, 0, 0]))

    def test_handles_crlf_header_without_consuming_the_first_pixel(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "image.ppm"
            source.write_bytes(b"P6\r\n1 1\r\n255\r\n" + bytes([32, 10, 13]))
            self.assertEqual(image_to_header.read_ppm(source), (1, 1, bytes([32, 10, 13])))

    def test_rejects_non_binary_ppm_and_incorrect_pixel_length(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "bad.ppm"
            source.write_bytes(b"P3\n1 1\n255\n255 0 0\n")
            with self.assertRaises(ValueError):
                image_to_header.read_ppm(source)
            source.write_bytes(b"P6\n1 1\n255\n")
            with self.assertRaises(ValueError):
                image_to_header.read_ppm(source)


if __name__ == "__main__":
    unittest.main()
