# Rag-chatBot

Ask questions about your own PDF notes and question papers. Answers come only from your files, and every answer links to the page it came from.

![Rag-chatBot answering a question, with the source page open beside it](screenshots/app.png)

## Features

- **Many PDFs in one library.** Tick the ones you want to search. Duplicate files are detected.
- **Page citations.** Click a number in an answer to see the exact page and passage.
- **Follow-up questions.** "Explain that more simply" works, and chats are saved.
- **Exam-length answers.** Choose 2, 5 or 10 marks.
- **Scanned notes.** Pages without text are read with OCR.
- **Questions in Hindi, Hinglish or English.**
- **Light, dark and phone layouts.**

## Run it

You need Python 3.12, Node 24 and a [Groq API key](https://console.groq.com/keys). Create a `.env` file in this folder:

```
GROQ_API_KEY=your_api_key_here
```

Then, on Windows:

```bash
python -m venv backend/venv
backend\venv\Scripts\pip install -r backend/requirements.txt
cd frontend
npm install
npm run build
cd ../backend
venv\Scripts\python -m uvicorn app.main:app
```

On macOS or Linux, use `backend/venv/bin/` in place of `backend\venv\Scripts\`.

Open http://127.0.0.1:8000. The first start downloads about 150 MB of search models.

### With Docker

```bash
docker compose up --build
```

This also runs Qdrant as a separate server. Its library is separate from the one above.

## How it works

1. **Read:** PyMuPDF extracts each page. RapidOCR reads pages that are only images.
2. **Index:** Pages are split into chunks and stored in Qdrant with a meaning vector (`bge-small-en-v1.5`) and a keyword vector (BM25).
3. **Plan:** A small model rewrites the question as a standalone English search query and detects requests for a summary.
4. **Search:** Meaning and keyword results are merged, then a cross-encoder picks the best 6 of 20.
5. **Answer:** `gpt-oss-120b` on Groq writes the answer from those chunks. The server removes citations to sources that do not exist.

| Part | Tools |
|---|---|
| Backend | FastAPI, SQLAlchemy, SQLite |
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Search | Qdrant, FastEmbed |
| Language model | Groq |

## Development

```bash
# Backend with auto-reload, from backend/
venv\Scripts\python -m uvicorn app.main:app --reload
# Frontend with hot reload on http://localhost:5173, from frontend/
npm run dev
# Tests, from backend/
venv\Scripts\pip install -r requirements-dev.txt
venv\Scripts\python -m pytest
```

Uploads, chats and the search index are stored in `backend/data/`. Settings are in `backend/app/config.py`, and each one can be set in `.env`.

## Limits

- There are no user accounts. Everyone who can open the app shares the same files and chats, so do not put it on the public internet yet.
- Chunks from your PDFs are sent to Groq to write answers. Searching and OCR run on your computer.
- Run a single server process, because uploads are processed inside it.

## License

This project is for educational purposes.
