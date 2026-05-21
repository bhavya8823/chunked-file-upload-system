const express = require('express');
const cors = require('cors');
const mysql = require('mysql2');
const fs=require('fs');
const path=require('path');
const multer = require('multer');
const crypto = require("crypto");
const unzipper = require("unzipper");

const upload = multer({storage: multer.memoryStorage()});

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const db = mysql.createConnection({
    host: '127.0.0.1',
    user: 'backend_user',
    password: 'Backend@123',
    database: 'chunk_upload'
});

db.connect(err => {
    if (err) {
        console.error('Database connection failed:', err);
        return;
    }
    console.log('Connected to MySQL database.');
});

async function tryFinalizeUpload(uploadId) {
  return new Promise((resolve, reject) => {
    const uploadQuery = `
      SELECT id, filename, total_chunks, status
      FROM uploads
      WHERE id = ?
    `;

    db.query(uploadQuery, [uploadId], (err, uploads) => {
      if (err || uploads.length === 0) return reject(err);

      const upload = uploads[0];

      if (upload.status === "COMPLETED") return resolve();

      const countQuery = `
        SELECT COUNT(*) AS received
        FROM chunks
        WHERE upload_id = ? AND status = 'RECEIVED'
      `;

      db.query(countQuery, [uploadId], async (err, result) => {
        if (err) return reject(err);

        if (result[0].received !== upload.total_chunks) {
          return resolve();
        }

        try {
          await finalizeUpload(uploadId);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
}

async function finalizeUpload(uploadId) {
  const uploadDir = path.join(__dirname, "uploads");
  const filePath = path.join(uploadDir, `upload_${uploadId}.zip`);
  const lockQuery = `
  UPDATE uploads
  SET status = 'PROCESSING'
  WHERE id = ? AND status = 'UPLOADING'
`;

  const result = await new Promise((resolve, reject) => {
    db.query(lockQuery, [uploadId], (err, res) => {
      if (err) return reject(err);
      resolve(res);
    });
  });

  if (result.affectedRows === 0) return;

  const hash = crypto.createHash("sha256");

  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on("data", (data) => hash.update(data));
    stream.on("end", resolve);
    stream.on("error", reject);
  });

  const finalHash = hash.digest("hex");

  const zipEntries = [];

  await new Promise((resolve, reject) => {
    fs.createReadStream(filePath)
      .pipe(unzipper.Parse())
      .on("entry", (entry) => {
        zipEntries.push(entry.path);
        entry.autodrain();
      })
      .on("close", resolve)
      .on("error", reject);
  });

  console.log("ZIP contents:", zipEntries);

  const updateQuery = `
    UPDATE uploads
    SET status = 'COMPLETED', final_hash = ?
    WHERE id = ?
  `;

  return new Promise((resolve, reject) => {
    db.query(updateQuery, [finalHash, uploadId], (err) => {
      if (err) return reject(err);
      resolve();
    });
  });
}

app.post("/upload/init", (req, res) => {
  const { filename, total_size, total_chunks } = req.body;

  if (!filename || !total_size || !total_chunks) {
    return res.status(400).json({ error: "Missing required fields" });
  }

const findUploadQuery = `
  SELECT * FROM uploads
  WHERE filename = ? AND total_size = ?
  LIMIT 1
`;

db.query(findUploadQuery, [filename, total_size], (err, results) => {
  if (err) {
    console.error(err);
    return res.status(500).json({ error: "Database error" });
  }

  if (results.length === 0) {
    const insertUploadQuery = `
  INSERT INTO uploads (filename, total_size, total_chunks, status)
  VALUES (?, ?, ?, 'UPLOADING')
`;

    db.query(
      insertUploadQuery,
      [filename, total_size, total_chunks],
      (err, insertResult) => {
        if (err) {
          console.error(err);
          return res.status(500).json({ error: "Failed to create upload" });
        }

        const uploadId = insertResult.insertId;

        return res.json({
          upload_id: uploadId,
          uploaded_chunks: [],
        });
      }
    );

    } else {
        const upload = results[0];
        const uploadId = upload.id;

        const findChunksQuery = `
  SELECT chunk_index FROM chunks
  WHERE upload_id = ? AND status = 'RECEIVED'
`;

        db.query(findChunksQuery, [uploadId], (err, chunkResults) => {
          if (err) {
            console.error(err);
            return res.status(500).json({ error: "Failed to fetch chunks" });
          }

          const uploadedChunks = chunkResults.map((row) => row.chunk_index);

          return res.json({
            upload_id: uploadId,
            uploaded_chunks: uploadedChunks,
          });
        });
      }
});

});

app.post("/upload/chunk", upload.single("chunk"), (req, res) => {
  const { upload_id, chunk_index, chunk_size } = req.body;
  const chunkBuffer = req.file?.buffer;

  if (!upload_id || chunk_index === undefined || !chunkBuffer) {
    return res.status(400).json({ error: "Missing chunk data" });
  }

const CHUNK_SIZE = 5 * 1024 * 1024;
const offset = chunk_index * CHUNK_SIZE;

const uploadDir = path.join(__dirname, "uploads");
const filePath = path.join(uploadDir, `upload_${upload_id}.zip`);

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir);
}

const writeStream = fs.createWriteStream(filePath, {
  flags: "a+",
  start: offset,
});

writeStream.write(chunkBuffer);
writeStream.end();

const insertChunkQuery = `
  INSERT INTO chunks (upload_id, chunk_index, status, received_at)
  VALUES (?, ?, 'RECEIVED', NOW())
  ON DUPLICATE KEY UPDATE status = 'RECEIVED'
`;

db.query(insertChunkQuery, [upload_id, chunk_index], (err) => {
  if (err) {
    console.error(err);
    return res.status(500).json({ error: "Failed to save chunk" });
  }

tryFinalizeUpload(upload_id)
  .then(() => {
    return res.json({ success: true });
  })
  .catch((err) => {
    console.error("Finalization error:", err);
    return res.status(500).json({ error: "Finalization failed" });

});
});
});

app.listen(3001, () => {
    console.log('Backend server is running on port 3001');
});