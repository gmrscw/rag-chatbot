import asyncio

import pymupdf
import pytest

from app.ingest import Chunk, Page, chunk_pages, read_pdf, split_text
from app.llm import number_citations
from conftest import make_pdf


def test_split_text_respects_size_and_keeps_every_word():
    words = [f"word{i}" for i in range(600)]
    pieces = split_text(" ".join(words), 300, 50)
    assert all(len(p) <= 300 for p in pieces)
    assert set(" ".join(pieces).split()) == set(words)


def test_split_text_overlaps_and_handles_unbroken_text():
    pieces = split_text(" ".join(f"w{i}" for i in range(200)), 200, 60)
    assert pieces[0].split()[-1] in pieces[1].split()
    assert "".join(split_text("x" * 1000, 300, 50)).count("x") >= 1000
    assert split_text("", 300, 50) == []


def test_chunks_keep_page_numbers():
    assert chunk_pages([Page(1, "first"), Page(2, ""), Page(3, "third")]) == [
        Chunk(1, "first"),
        Chunk(3, "third"),
    ]


def test_read_pdf(tmp_path):
    path = tmp_path / "a.pdf"
    path.write_bytes(make_pdf("Hello operating systems", "Second page"))
    pages = read_pdf(path)
    assert [p.number for p in pages] == [1, 2]
    assert "Hello operating systems" in pages[0].text


def test_scanned_page_is_read_with_ocr(tmp_path):
    with pymupdf.open() as source:
        source.new_page(width=400, height=200).insert_text((30, 100), "DEADLOCK PREVENTION", fontsize=26)
        image = source[0].get_pixmap(dpi=200).tobytes("png")
    path = tmp_path / "scan.pdf"
    with pymupdf.open() as scan:
        page = scan.new_page(width=400, height=200)
        page.insert_image(page.rect, stream=image)
        scan.save(path)
    page = read_pdf(path)[0]
    assert page.ocr
    assert "DEADLOCK" in page.text.upper()


def test_password_protected_pdf(tmp_path):
    path = tmp_path / "locked.pdf"
    with pymupdf.open() as pdf:
        pdf.new_page()
        pdf.save(path, encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw="x", owner_pw="y")
    with pytest.raises(ValueError, match="password"):
        read_pdf(path)


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("a [A].", "a [1]."),
        ("a 【B†L1-L3】", "a [2]"),
        ("a [A, C]", "a [1] [3]"),
        ("a [\u200bA]", "a [1]"),
        ("no such source [F]", "no such source "),
        ("see [link](x), list[0] and [note", "see [link](x), list[0] and [note"),
    ],
)
@pytest.mark.parametrize("size", [1, 3, 100])
def test_number_citations(raw, expected, size):
    async def run():
        async def parts():
            for i in range(0, len(raw), size):
                yield raw[i : i + size]

        return "".join([text async for text in number_citations(parts(), 3)])

    assert asyncio.run(run()) == expected


def test_search_filters_by_document_and_delete(index):
    index.add("os", [Chunk(1, "a process is a program in execution"), Chunk(2, "threads share memory")])
    index.add("nlp", [Chunk(1, "a process for tokenizing text")])
    assert index.search("program execution process", ["os", "nlp"])[0].doc_id == "os"
    assert {h.doc_id for h in index.search("process", ["nlp"])} == {"nlp"}
    index.delete("os")
    assert {h.doc_id for h in index.search("process", ["os", "nlp"])} == {"nlp"}


def test_overview_covers_every_document_in_order(index):
    index.add("a", [Chunk(i, f"a{i}") for i in range(1, 31)])
    index.add("b", [Chunk(1, "b1")])
    hits = index.overview(["a", "b"])
    assert [h.page for h in hits if h.doc_id == "a"] == [1, 6, 11, 16, 21, 26]
    assert [h.text for h in hits if h.doc_id == "b"] == ["b1"]
