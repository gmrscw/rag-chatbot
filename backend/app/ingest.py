"""Turn a PDF into page-aware chunks, using OCR for pages that have no text layer."""

import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import pymupdf

from .config import settings

# Pages with less text than this are treated as scans if they contain an image.
MIN_TEXT_CHARS = 40
# Split points, from most to least preferred.
SEPARATORS = ("\n\n", "\n", ". ", " ")


@dataclass
class Page:
    number: int  # 1-based, matches what a PDF viewer shows
    text: str
    ocr: bool = False


@dataclass
class Chunk:
    page: int
    text: str


@lru_cache(maxsize=1)
def _ocr_engine():
    from rapidocr_onnxruntime import RapidOCR

    return RapidOCR()


def _ocr_page(page: pymupdf.Page) -> str:
    image = page.get_pixmap(dpi=200).tobytes("png")
    result, _ = _ocr_engine()(image)
    return "\n".join(line[1] for line in result or [])


def clean(text: str) -> str:
    text = text.replace("\x00", "").replace("\u00ad", "")
    text = re.sub(r"[ \t\u00a0]+", " ", text)
    text = re.sub(r" ?\n ?", "\n", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def read_pdf(path: Path) -> list[Page]:
    with pymupdf.open(path) as pdf:
        if pdf.needs_pass:
            raise ValueError("This PDF is password protected. Remove the password and upload it again.")
        pages = []
        for number, page in enumerate(pdf, start=1):
            text = clean(page.get_text("text", sort=True))
            ocr = False
            if len(text) < MIN_TEXT_CHARS and page.get_images():
                scanned = clean(_ocr_page(page))
                if len(scanned) > len(text):
                    text, ocr = scanned, True
            pages.append(Page(number, text, ocr))
        return pages


def split_text(text: str, size: int, overlap: int) -> list[str]:
    """Split text into pieces of at most `size` characters, preferring natural breaks."""
    pieces = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        if end < len(text):
            for separator in SEPARATORS:
                # Never break in the first half, so chunks stay a useful length.
                cut = text.rfind(separator, start + size // 2, end)
                if cut != -1:
                    end = cut + len(separator)
                    break
        piece = text[start:end].strip()
        if piece:
            pieces.append(piece)
        if end >= len(text):
            break
        # Step back for the overlap, then forward to a word boundary.
        next_start = max(end - overlap, start + 1)
        boundary = re.search(r"\s", text[next_start:end])
        start = next_start + boundary.end() if boundary else end
    return pieces


def chunk_pages(pages: list[Page]) -> list[Chunk]:
    return [
        Chunk(page.number, piece)
        for page in pages
        for piece in split_text(page.text, settings.chunk_size, settings.chunk_overlap)
    ]
