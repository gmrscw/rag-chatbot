import json

from app import llm
from app.config import settings
from conftest import make_pdf


def upload(client, name="os.pdf", *pages):
    content = make_pdf(*(pages or ("A process is a program in execution.",)))
    return client.post("/api/documents", files={"file": (name, content, "application/pdf")})


def ask(client, message, **extra):
    response = client.post("/api/chat", json={"message": message, **extra})
    assert response.status_code == 200, response.text
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]


def test_upload_is_indexed(client):
    assert upload(client).status_code == 201
    [doc] = client.get("/api/documents").json()
    assert (doc["status"], doc["pages"], doc["chunks"]) == ("ready", 1, 1)


def test_upload_rejects_bad_files(client, monkeypatch):
    bad = client.post("/api/documents", files={"file": ("x.pdf", b"hello", "application/pdf")})
    assert bad.status_code == 400
    content = make_pdf("same")
    client.post("/api/documents", files={"file": ("one.pdf", content)})
    duplicate = client.post("/api/documents", files={"file": ("two.pdf", content)})
    assert duplicate.status_code == 409 and "one.pdf" in duplicate.json()["detail"]
    monkeypatch.setattr(settings, "max_upload_mb", 0)
    assert upload(client, "big.pdf", "new").status_code == 413


def test_upload_name_cannot_escape_the_upload_folder(client):
    assert upload(client, "..\\..\\evil.pdf").json()["filename"] == "evil.pdf"
    assert all(p.parent == settings.upload_dir for p in settings.upload_dir.iterdir())


def test_empty_and_damaged_pdfs_are_marked_failed(client):
    upload(client, "blank.pdf", "")
    client.post("/api/documents", files={"file": ("broken.pdf", b"%PDF-1.7 broken")})
    docs = client.get("/api/documents").json()
    assert [d["status"] for d in docs] == ["failed", "failed"]
    assert all(d["error"] for d in docs)


def test_answer_has_sources_and_is_saved(client):
    upload(client)
    events = ask(client, "What is a process?")
    assert [e["type"] for e in events] == ["chat", "sources", "token", "token", "done"]
    assert events[1]["sources"][0]["page"] == 1
    saved = client.get(f"/api/chats/{events[0]['id']}").json()
    assert [m["role"] for m in saved["messages"]] == ["user", "assistant"]
    assert saved["messages"][1]["content"] == "A process is a program in execution [1]."
    assert saved["messages"][1]["sources"][0]["filename"] == "os.pdf"


def test_follow_up_gets_history(client):
    upload(client)
    chat_id = ask(client, "What is a process?")[0]["id"]
    ask(client, "Explain it simply", chat_id=chat_id)
    history = client.planner_calls[-1]["history"]
    assert [m["role"] for m in history] == ["user", "assistant"]
    assert len(client.get("/api/chats").json()) == 1


def test_question_can_be_limited_to_some_documents(client):
    upload(client, "os.pdf", "A process is a program")
    nlp = upload(client, "nlp.pdf", "A process for tokenizing").json()
    events = ask(client, "process", document_ids=[nlp["id"]])
    assert {s["filename"] for s in events[1]["sources"]} == {"nlp.pdf"}


def test_chat_needs_a_ready_document(client):
    assert client.post("/api/chat", json={"message": "hi"}).status_code == 400
    upload(client)
    assert client.post("/api/chat", json={"message": "   "}).status_code == 400
    assert client.post("/api/chat", json={"message": "hi", "document_ids": []}).status_code == 400
    assert client.post("/api/chat", json={"message": "hi", "chat_id": "nope"}).status_code == 404


def test_model_error_is_reported_and_partial_answer_kept(client, monkeypatch):
    async def failing(*_args):
        yield "Partial"
        raise llm.LLMError("Rate limit")

    monkeypatch.setattr(llm, "stream_answer", failing)
    upload(client)
    events = ask(client, "process")
    assert events[-1] == {"type": "error", "message": "Rate limit"}
    assert client.get(f"/api/chats/{events[0]['id']}").json()["messages"][1]["content"] == "Partial"


def test_deleting_document_removes_file_and_search_results(client, index):
    doc = upload(client).json()
    assert client.get(f"/api/documents/{doc['id']}/file").content.startswith(b"%PDF")
    page = client.get(f"/api/documents/{doc['id']}/pages/1.png")
    assert page.headers["content-type"] == "image/png"
    assert client.get(f"/api/documents/{doc['id']}/pages/9.png").status_code == 404
    assert client.delete(f"/api/documents/{doc['id']}").status_code == 204
    assert client.get("/api/documents").json() == []
    assert client.get(f"/api/documents/{doc['id']}/file").status_code == 404
    assert index.search("process", [doc["id"]]) == []


def test_deleting_chat(client):
    upload(client)
    chat_id = ask(client, "process")[0]["id"]
    assert client.delete(f"/api/chats/{chat_id}").status_code == 204
    assert client.get(f"/api/chats/{chat_id}").status_code == 404
