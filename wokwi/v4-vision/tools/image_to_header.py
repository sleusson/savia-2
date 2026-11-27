#!/usr/bin/env python3
"""Convert an RGB P6 PPM image to a small C++ header for the Wokwi vision node."""

import argparse
from pathlib import Path


def ppm_tokens(data):
    index = 0
    tokens = []
    while len(tokens) < 4:
        while index < len(data) and data[index] in b" \t\r\n":
            index += 1
        if index < len(data) and data[index] == ord("#"):
            while index < len(data) and data[index] not in b"\r\n":
                index += 1
            continue
        start = index
        while index < len(data) and data[index] not in b" \t\r\n":
            index += 1
        if start == index:
            raise ValueError("Invalid PPM header")
        tokens.append(data[start:index])
    return tokens, index


def read_ppm(path):
    data = path.read_bytes()
    tokens, offset = ppm_tokens(data)
    if tokens[0] != b"P6":
        raise ValueError("Only binary RGB P6 PPM images are supported")
    width, height, maximum = map(int, tokens[1:])
    if width < 1 or height < 1 or maximum != 255:
        raise ValueError("PPM must have positive dimensions and max value 255")
    if offset >= len(data) or data[offset] not in b" \t\r\n":
        raise ValueError("PPM header must separate metadata from pixel bytes")
    if data[offset:offset + 2] == b"\r\n":
        offset += 2
    else:
        offset += 1
    pixels = data[offset:]
    if len(pixels) != width * height * 3:
        raise ValueError("PPM pixel data length does not match its dimensions")
    return width, height, pixels


def resize_nearest(width, height, pixels, target_width, target_height):
    output = bytearray()
    for y in range(target_height):
        source_y = y * height // target_height
        for x in range(target_width):
            source_x = x * width // target_width
            offset = (source_y * width + source_x) * 3
            output.extend(pixels[offset:offset + 3])
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--width", type=int, required=True)
    parser.add_argument("--height", type=int, required=True)
    args = parser.parse_args()
    if args.width < 1 or args.height < 1 or args.width * args.height * 3 > 65536:
        parser.error("RGB model tensor must contain at most 65536 values")
    source_width, source_height, source = read_ppm(args.input)
    pixels = resize_nearest(source_width, source_height, source, args.width, args.height)
    values = ",".join(str(value) for value in pixels)
    content = (
        "#pragma once\n"
        "#include <stdint.h>\n"
        f"constexpr uint16_t PLANT_IMAGE_WIDTH = {args.width};\n"
        f"constexpr uint16_t PLANT_IMAGE_HEIGHT = {args.height};\n"
        f"constexpr uint8_t PLANT_IMAGE_DATA[] = {{{values}}};\n"
    )
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(content, encoding="ascii")
    print(f"Generated {args.output} ({args.width}x{args.height}, RGB, source {source_width}x{source_height})")


if __name__ == "__main__":
    main()
