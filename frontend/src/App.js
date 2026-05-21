import { useState, useRef } from 'react';


function App() {
  const [file, setFile] = useState(null);
  const [chunks, setChunks] = useState([]);
  const [uploadId, setUploadId] = useState(null);
  const [progress, setProgress] = useState(0);
  const [startTime, setStartTime] = useState(null);

   const activeUploadsRef = useRef(0);
   const MAX_CONCURRENT = 3;

  const CHUNK_SIZE = 5 * 1024 * 1024;

  function createChunks(file) {
    const chunks = [];
    let index = 0;

    for (let start = 0; start < file.size; start += CHUNK_SIZE) {
      const end = Math.min(start + CHUNK_SIZE, file.size);
      chunks.push({
        index,
        blob: file.slice(start, end),
        status: "PENDING",
        retries: 0,
      });
      index++;
    }

    return chunks;
  }

  function markUploadedChunks(chunks, uploadedChunks) {
    return chunks.map((chunk) =>
      uploadedChunks.includes(chunk.index)
        ? { ...chunk, status: "SUCCESS" }
        : chunk
    );
  }

  async function uploadChunk(chunk, uploadId) {
    const formData = new FormData();
    formData.append("chunk", chunk.blob);
    formData.append("upload_id", uploadId);
    formData.append("chunk_index", chunk.index);

    try {
      const res = await fetch("http://localhost:3001/upload/chunk", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) throw new Error("Upload failed");

      return true;
    } catch (err) {
      return false;
    }
  }

  async function uploadWithRetry(chunk, uploadId) {
    while (chunk.retries < 3) {
      const success = await uploadChunk(chunk, uploadId);
      if (success) return true;

      chunk.retries++;
      const delay = Math.pow(2, chunk.retries) * 1000;
      await new Promise((res) => setTimeout(res, delay));
    }

    return false;
  }

  function calculateProgress(chunks) {
    const done = chunks.filter((c) => c.status === "SUCCESS").length;
    return Math.floor((done / chunks.length) * 100);
  }

  async function initUpload(file) {
  const res = await fetch("http://localhost:3001/upload/init", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      filename: file.name,
      total_size: file.size,
      total_chunks: Math.ceil(file.size / CHUNK_SIZE),
    }),
  });

  return res.json();
}

async function uploadChunks(chunksList, uploadId) {
  let localChunks = [...chunksList];

  const uploadNext = async () => {
    if (activeUploadsRef.current >= MAX_CONCURRENT) return;

    const nextChunk = localChunks.find((c) => c.status === "PENDING");

    if (!nextChunk) return;

    activeUploadsRef.current++;
    nextChunk.status = "UPLOADING";
    setChunks([...localChunks]);

    const success = await uploadWithRetry(nextChunk, uploadId);

    nextChunk.status = success ? "SUCCESS" : "ERROR";
    activeUploadsRef.current--;

    const newProgress = calculateProgress(localChunks);
    setProgress(newProgress);

    uploadNext();
  };

  for (let i = 0; i < MAX_CONCURRENT; i++) {
    uploadNext();
  }
}

async function startUpload(file) {
  setStartTime(Date.now());

  const initData = await initUpload(file);
  setUploadId(initData.upload_id);

  let allChunks = createChunks(file);

  allChunks = markUploadedChunks(allChunks, initData.uploaded_chunks);

  setChunks(allChunks);

  uploadChunks(allChunks, initData.upload_id);
}

function calculateSpeedAndETA() {
  if (!startTime) return { speed: 0, eta: 0 };

  const elapsedSeconds = (Date.now() - startTime) / 1000;
  const uploadedBytes =
    chunks.filter((c) => c.status === "SUCCESS").length * CHUNK_SIZE;

  const speed = uploadedBytes / elapsedSeconds; 
  const remainingBytes = file.size - uploadedBytes;
  const eta = speed > 0 ? remainingBytes / speed : 0;

  return {
    speed: (speed / (1024 * 1024)).toFixed(2), 
    eta: Math.ceil(eta),
  };
}

const { speed, eta } = calculateSpeedAndETA();

  return (
    <div style={{ padding: "20px" }}>
      <h2>Chunked File Uploader</h2>
      <input type="file" onChange={(e) => setFile(e.target.files[0])} />
      {file && <p>Selected file: {file.name}</p>}
      <button
        disabled={!file}
        onClick={() => startUpload(file)}
        style={{ marginTop: "10px" }}
      >
        Start Upload
      </button>
      <div style={{ marginTop: "20px" }}>
        <div>Progress: {progress}%</div>
        <div
          style={{
            width: "100%",
            height: "20px",
            border: "1px solid #333",
          }}
        >
          <div
            style={{
              width: `${progress}%`,
              height: "100%",
              backgroundColor: "green",
            }}
          />
        </div>
      </div>
      <div style={{ marginTop: "20px" }}>
        <h4>Chunk Status</h4>
        <div style={{ display: "flex", flexWrap: "wrap" }}>
          {chunks.map((chunk) => (
            <div
              key={chunk.index}
              style={{
                width: "30px",
                height: "30px",
                margin: "4px",
                textAlign: "center",
                lineHeight: "30px",
                backgroundColor:
                  chunk.status === "SUCCESS"
                    ? "green"
                    : chunk.status === "UPLOADING"
                    ? "orange"
                    : chunk.status === "ERROR"
                    ? "red"
                    : "#ccc",
                color: "white",
                fontSize: "12px",
              }}
            >
              {chunk.index}
            </div>
          ))}
        </div>
      </div>
      <p>Speed: {speed} MB/s</p>
      <p>ETA: {eta} seconds</p>
    </div>
  );
}

export default App;