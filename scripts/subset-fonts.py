#!/usr/bin/env python3
"""
Subset Source Han Serif SC, EB Garamond, and optional CJK Kaiti (e.g. LXGW WenKai)
fonts to WOFF2 using the exact character set used across the built site.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from fontTools.subset import main as subset_main


# Western Latin + diacritics/macrons + non-CJK general punctuation.
# Intentionally excludes CJK/fullwidth punctuation and shared codepoints that
# render fullwidth in CJK serif fonts (· U+00B7, —/― U+2014-2015, ‘’ U+2018-2019,
# “” U+201C-201D, • U+2022, ‥/…/‧ U+2025-2027, plus CJK brackets 《》〈〉 etc.)
# so those punctuation marks always come from the CJK serif / Kaiti font.
EN_UNICODE_RANGES = (
    "U+0020-007E",
    "U+00A0-00B6",
    "U+00B8-024F",
    "U+1E00-1EFF",
    "U+2000-2013",
    "U+2016-2017",
    "U+201A-201B",
    "U+201E-2021",
    "U+2023-2024",
    "U+2028-206F",
)


def run_subset(
    src: Path,
    dest: Path,
    text_file: Path | None = None,
    extra_unicodes: str = "",
) -> bool:
    dest.parent.mkdir(parents=True, exist_ok=True)
    args = [
        str(src),
        f"--output-file={dest}",
        "--flavor=woff2",
        "--layout-features=*",
        "--desubroutinize",
    ]
    if text_file is not None:
        args.append(f"--text-file={text_file}")
    if extra_unicodes:
        args.append(f"--unicodes={extra_unicodes}")
    try:
        subset_main(args)
        return dest.exists()
    except SystemExit as exc:
        return exc.code in (0, None) and dest.exists()
    except Exception as exc:
        print(f"[fonts] Failed to subset {src.name}: {exc}", file=sys.stderr)
        return False


def find_first(directory: Path | None, candidates: list[str]) -> Path | None:
    if not directory or not directory.exists():
        return None
    for name in candidates:
        p = directory / name
        if p.exists():
            return p
    return None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--text-file", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--css-out", required=True)
    parser.add_argument("--base-path", default="/")
    parser.add_argument("--zh-dir", default="")
    parser.add_argument("--jp-dir", default="")
    parser.add_argument("--jp-text-file")
    parser.add_argument("--en-dir", default="")
    parser.add_argument("--zh-kai-dir", default="")
    args = parser.parse_args()

    text_file = Path(args.text_file)
    out_dir = Path(args.out_dir)
    css_out = Path(args.css_out)
    base_path = args.base_path if args.base_path.endswith("/") else f"{args.base_path}/"

    zh_dir = Path(args.zh_dir).expanduser() if args.zh_dir else None
    en_dir = Path(args.en_dir).expanduser() if args.en_dir else None
    zh_kai_dir = Path(args.zh_kai_dir).expanduser() if args.zh_kai_dir else None

    rules: list[str] = []

    # 1. EB Garamond (Latin + extended Latin macrons + Western punctuation only;
    #    excludes CJK/fullwidth punctuation so Source Han Serif / Kaiti owns them)
    latin_unicodes = ",".join(EN_UNICODE_RANGES)
    latin_unicode_range = ", ".join(EN_UNICODE_RANGES)
    en_specs = [
        ("EBG-R-W400.ttf", ["EBG-R-W400.ttf", "EBGaramond-Regular.ttf", "EBGaramond[wght].ttf"], 400, "normal", "eb-garamond-regular.woff2"),
        ("EBG-It-W400.ttf", ["EBG-It-W400.ttf", "EBGaramond-Italic.ttf", "EBGaramond-Italic[wght].ttf"], 400, "italic", "eb-garamond-italic.woff2"),
        ("EBG-R-W700.ttf", ["EBG-R-W700.ttf", "EBGaramond-Bold.ttf"], 700, "normal", "eb-garamond-bold.woff2"),
        ("EBG-It-W700.ttf", ["EBG-It-W700.ttf", "EBGaramond-BoldItalic.ttf"], 700, "italic", "eb-garamond-bold-italic.woff2"),
    ]
    for _label, candidates, weight, style, out_name in en_specs:
        src = find_first(en_dir, candidates)
        if not src:
            continue
        dest = out_dir / out_name
        if run_subset(src, dest, text_file=None, extra_unicodes=latin_unicodes):
            rules.append(
                f"""@font-face {{
  font-family: "Folia En Serif";
  src: url("{base_path}fonts/{out_name}") format("woff2");
  font-weight: {weight};
  font-style: {style};
  font-display: swap;
  unicode-range: {latin_unicode_range};
}}"""
            )

    # 2. Source Han Serif SC (exact site character subset, upright serif)
    zh_specs = [
        (["SourceHanSerifSC-Regular.otf", "SourceHanSerifCN-Regular.otf"], 400, "source-han-serif-sc-regular.woff2"),
        (["SourceHanSerifSC-Bold.otf", "SourceHanSerifCN-Bold.otf"], 700, "source-han-serif-sc-bold.woff2"),
    ]
    for candidates, weight, out_name in zh_specs:
        src = find_first(zh_dir, candidates)
        if not src:
            continue
        dest = out_dir / out_name
        if run_subset(src, dest, text_file):
            size_kb = dest.stat().st_size / 1024
            print(f"[fonts] Generated {out_name} ({size_kb:.1f} KB)")
            rules.append(
                f"""@font-face {{
  font-family: "Folia Zh Serif";
  src: url("{base_path}fonts/{out_name}") format("woff2");
  font-weight: {weight};
  font-style: normal;
  font-display: swap;
}}"""
            )

    jp_dir = Path(args.jp_dir).expanduser() if args.jp_dir else None
    jp_text_file = Path(args.jp_text_file) if args.jp_text_file is not None else text_file
    if jp_dir and jp_text_file.read_text(encoding="utf-8").strip():
        for style, weight in [("Regular", 400), ("Bold", 700)]:
            src = find_first(jp_dir, [
                f"SourceHanSerifJP-{style}.otf",
                f"NotoSerifJP-{style}.otf",
                f"NotoSerifJP-{style}.ttf",
            ])
            out_name = f"source-han-serif-jp-{style.lower()}.woff2"
            dest = out_dir / out_name
            if src and run_subset(src, dest, jp_text_file):
                size_kb = dest.stat().st_size / 1024
                print(f"[fonts] Generated {out_name} ({size_kb:.1f} KB)")
                rules.append(
                    f"""@font-face {{
  font-family: "Folia Jp Serif";
  src: url("{base_path}fonts/{out_name}") format("woff2");
  font-weight: {weight};
  font-style: normal;
  font-display: swap;
}}"""
                )

    # 3. CJK Kaiti (e.g. LXGW WenKai) mapped to upright italics for CJK — avoids faux slanting
    zh_kai_specs = [
        (
            [
                "LXGWWenKai-Regular.ttf",
                "LXGWWenKaiGB-Regular.ttf",
                "LXGWWenKaiLite-Regular.ttf",
                "Kaiti.ttf",
                "FZKTK.TTF",
            ],
            400,
            "zh-kai-regular.woff2",
        ),
        (
            [
                "LXGWWenKai-Medium.ttf",
                "LXGWWenKai-Bold.ttf",
                "LXGWWenKaiGB-Medium.ttf",
                "FZKTB.TTF",
            ],
            700,
            "zh-kai-bold.woff2",
        ),
    ]
    for candidates, weight, out_name in zh_kai_specs:
        src = find_first(zh_kai_dir, candidates)
        if not src:
            continue
        dest = out_dir / out_name
        if run_subset(src, dest, text_file):
            size_kb = dest.stat().st_size / 1024
            print(f"[fonts] Generated {out_name} ({size_kb:.1f} KB)")
            rules.append(
                f"""@font-face {{
  font-family: "Folia Zh Kai";
  src: url("{base_path}fonts/{out_name}") format("woff2");
  font-weight: {weight};
  font-style: normal;
  font-display: swap;
}}

@font-face {{
  font-family: "Folia Zh Kai";
  src: url("{base_path}fonts/{out_name}") format("woff2");
  font-weight: {weight};
  font-style: italic;
  font-display: swap;
}}

@font-face {{
  font-family: "Folia Zh Serif";
  src: url("{base_path}fonts/{out_name}") format("woff2");
  font-weight: {weight};
  font-style: italic;
  font-display: swap;
}}"""
            )

    if rules:
        css_out.parent.mkdir(parents=True, exist_ok=True)
        css_out.write_text("\n\n".join(rules) + "\n", encoding="utf-8")
        return 0

    return 2


if __name__ == "__main__":
    raise SystemExit(main())
