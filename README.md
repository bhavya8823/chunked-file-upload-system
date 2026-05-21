# Chunked File Upload System

A resilient, resumable chunked file upload system built with React, Node.js, and MySQL.

## Features

### Frontend
- Splits large files into chunks using Blob.slice
- Limits uploads to 3 concurrent chunks
- Retries failed chunks with exponential backoff
- Supports resumable uploads after refresh
- Displays global progress, per-chunk status, upload speed, and ETA

### Backend
- Streams chunks directly to disk (no full file in memory)
- Handles duplicate chunk uploads safely (idempotent)
- Tracks upload and chunk status in database
- Automatically finalizes uploads after last chunk
- Computes SHA-256 hash of final file
- Streams ZIP contents to list files without extraction

### Database
- `uploads` table tracks overall upload state
- `chunks` table tracks individual chunk state
- Database acts as the source of truth

## Tech Stack
- React (Frontend)
- Node.js + Express (Backend)
- MySQL (Database)
- Multer, fs streams, crypto, unzipper

## How It Works
1. Frontend requests upload initialization
2. Backend responds with upload ID and already uploaded chunks
3. Frontend uploads missing chunks with concurrency control
4. Backend streams chunks to correct offsets on disk
5. After all chunks arrive, backend finalizes the upload

## How to Run

### Backend
```bash
cd backend
npm install
node index.js
