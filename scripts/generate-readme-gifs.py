# Copyright 2026 eiji ikemura
# SPDX-License-Identifier: Apache-2.0
"""Compose localized README tours from existing real UI captures; no API calls.

Requires an existing Pillow installation. Original captures are never changed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]
WIDTH, HEIGHT = 1120, 720
NAVY, TEAL, MUTED = '#101d30', '#5de4cf', '#b4c3d7'
SCENES = [
    ('sql', 'sql-workspace', (285, 100, 1585, 670),
     'SQLを実行し、結果を確認', 'SQL・バインド変数・実行計画・Commit／Rollback',
     'Write SQL. See the results.', 'SQL, bind values, execution plans and Commit / Rollback'),
    ('git', 'git-source-history', (540, 400, 3100, 1830),
     'ストアドの変更をGitで管理', 'ソースの差分・コミット履歴を同じ画面で確認',
     'Version your database source.', 'Review source changes and Git history side by side'),
    ('ai', 'ai-coding-assistant', (310, 170, 1590, 900),
     '文脈を渡して、AIの提案をレビュー', '関連する定義を選択。AIはDBに直接接続しません',
     'Bring context to your AI assistant.', 'Choose relevant definitions. AI has no direct DB access'),
    ('trace', 'trace-debugging', (295, 155, 1590, 885),
     '実行順と変数の値から原因を追う', '記録したトレースを再生し、ソース行と値を確認',
     'Follow the execution, not a guess.', 'Replay recorded steps alongside source and variable values'),
    ('er', 'er-diagram', (540, 210, 3100, 1830),
     'ER図で構造を見渡し、Gitへ保存', 'テーブル間の関係を可視化。設計の変更履歴も管理',
     'Explore relationships. Version the design.', 'Visualize tables and keep custom ER diagrams in Git'),
    ('data', 'data-generator', (285, 150, 1585, 900),
     'ルールを組み合わせてテストデータ作成', '連番・正規表現・選択肢・NULL率とAI支援',
     'Build realistic test data.', 'Sequences, patterns, choices, NULL ratios and AI assistance'),
    ('regression', 'stored-regression', (190, 170, 1410, 1070),
     '期待値を保存して、変更後も繰り返し検証', '引数・期待値・確認SQLを使うストアドの回帰テスト',
     'Keep expected behavior under test.', 'Repeat stored calls with saved inputs and verification SQL'),
]


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def choose_font(locale: str, override: str | None) -> Path:
    if override:
        candidate = Path(override)
        if not candidate.is_file():
            raise FileNotFoundError(candidate)
        return candidate
    candidates = ([
        '/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc',
        '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
        'C:/Windows/Fonts/YuGothB.ttc',
    ] if locale == 'ja' else [
        '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        'C:/Windows/Fonts/arialbd.ttf',
    ])
    for name in candidates:
        if Path(name).is_file():
            return Path(name)
    raise RuntimeError(f'Provide a suitable {locale} font with --{locale}-font.')


def source_for(locale: str, name: str) -> Path:
    if name in ('git-source-history', 'er-diagram'):
        suffix = '-ja' if locale == 'ja' else ''
        return ROOT / f'docs/screenshots/{name}{suffix}.png'
    return ROOT / f'docs/screenshots/manual/{locale}/{name}.png'


def caption(draw: ImageDraw.ImageDraw, xy: tuple[int, int], value: str,
            font_path: Path, size: int, color: str, max_width: int) -> None:
    font = ImageFont.truetype(str(font_path), size)
    if draw.textbbox((0, 0), value, font=font)[2] > max_width:
        raise ValueError(f'Caption does not fit: {value}')
    draw.text(xy, value, font=font, fill=color)


def render(locale: str, font_path: Path, destination: Path, overwrite: bool) -> dict:
    target = destination / f'monabase-overview.{locale}.gif'
    if target.exists() and not overwrite:
        raise FileExistsError(f'{target} exists; pass --overwrite explicitly.')
    icon = Image.open(ROOT / 'src/assets/icon.png').convert('RGBA')
    icon.thumbnail((30, 30), Image.Resampling.LANCZOS)
    frames, timings, sources = [], [], []
    for index, (key, name, box, ja_title, ja_body, en_title, en_body) in enumerate(SCENES):
        source = source_for(locale, name)
        before = digest(source)
        with Image.open(source) as screenshot:
            actual = screenshot.convert('RGB')
        if not (0 <= box[0] < box[2] <= actual.width and 0 <= box[1] < box[3] <= actual.height):
            raise ValueError(f'Crop exceeds screenshot: {source}')
        crop = actual.crop(box)
        # The editorial camera moves over actual pixels; UI text and values are not recreated.
        for phase in range(4):
            canvas = Image.new('RGB', (WIDTH, HEIGHT), NAVY)
            draw = ImageDraw.Draw(canvas)
            canvas.paste(icon, (24, 18), icon)
            caption(draw, (64, 21), 'MonaBase', font_path, 19, '#ffffff', 210)
            caption(draw, (WIDTH - 114, 24), f'{index+1:02} / {len(SCENES):02}', font_path, 16, TEAL, 94)
            caption(draw, (26, 64), ja_title if locale == 'ja' else en_title,
                    font_path, 30, '#ffffff', WIDTH - 50)
            caption(draw, (27, 109), ja_body if locale == 'ja' else en_body,
                    font_path, 17, MUTED, WIDTH - 50)
            draw.rounded_rectangle((23, 153, WIDTH - 23, 650), radius=12, fill='#e9eef5')
            scale = 1 + phase * 0.012
            w, h = round(crop.width / scale), round(crop.height / scale)
            x, y = 0, 0
            area = crop.crop((x, y, x+w, y+h))
            view = ImageOps.contain(area, (WIDTH - 62, 477), Image.Resampling.LANCZOS)
            canvas.paste(view, ((WIDTH-view.width)//2, 163+(477-view.height)//2))
            caption(draw, (26, 674), 'Oracle  /  PostgreSQL  /  MySQL', font_path, 16, MUTED, 430)
            total = len(SCENES)
            for n in range(total):
                start = 700 + n * 55
                draw.rounded_rectangle((start, 682, start+41, 687), radius=2,
                                       fill=TEAL if n <= index else '#31445d')
            frames.append(canvas)
            timings.append(700)
        if digest(source) != before:
            raise RuntimeError('Source capture changed during rendering.')
        sources.append({'feature': key, 'path': str(source.relative_to(ROOT)), 'sha256': before, 'crop': box})
    # One palette prevents flashing between frames while preserving readable UI text.
    atlas = Image.new('RGB', (280 * len(SCENES), 180))
    for n in range(len(SCENES)):
        atlas.paste(frames[n*4].resize((280, 180), Image.Resampling.LANCZOS), (n*280, 0))
    palette = atlas.quantize(colors=256)
    quantized = [frame.quantize(palette=palette, dither=Image.Dither.NONE) for frame in frames]
    quantized[0].save(target, save_all=True, append_images=quantized[1:],
                      duration=timings, loop=0, optimize=True, disposal=1)
    with Image.open(target) as gif:
        assert gif.size == (WIDTH, HEIGHT) and gif.info['loop'] == 0
        seconds = 0
        for n in range(gif.n_frames):
            gif.seek(n)
            gif.load()
            seconds += gif.info['duration'] / 1000
        assert abs(seconds - 19.6) < .01
        assert target.stat().st_size <= 5 * 1024 * 1024, 'GIF exceeds the 5 MiB project budget.'
        count = gif.n_frames
    return {'locale': locale, 'path': str(target.relative_to(ROOT)), 'sha256': digest(target),
            'bytes': target.stat().st_size, 'width': WIDTH, 'height': HEIGHT,
            'seconds': seconds, 'frames': count, 'loop': 0, 'sources': sources,
            'note': 'Animated tour composed from actual localized UI stills using fictional data. Not a continuous live recording or a new AI request.'}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--overwrite', action='store_true')
    parser.add_argument('--ja-font')
    parser.add_argument('--en-font')
    args = parser.parse_args()
    output = ROOT / 'docs/screenshots'
    reports = [render(locale, choose_font(locale, getattr(args, locale + '_font')), output, args.overwrite)
               for locale in ('ja', 'en')]
    print(json.dumps(reports, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
