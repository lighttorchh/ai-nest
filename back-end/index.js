const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const { Pool } = require('pg');
const multer = require('multer');
const path = require('path');
const axios = require('axios');

const app = express();
const server = http.createServer(app);

// 1. Enable CORS and WebSockets
app.use(cors());
const io = new Server(server, {
    cors: { origin: "*", methods: ["GET", "POST"] }
});

const PORT = process.env.PORT || 8080;
app.use(express.json());

const pool = new Pool({
  host: process.env.DB_HOST || 'database',
  port: process.env.DB_PORT || 5432,
  user: process.env.DB_USER || 'admin',
  password: process.env.DB_PASS || 'password123',
  database: process.env.DB_NAME || 'sawit_monitoring'
});

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, process.env.AUDIO_STORAGE_PATH || '/app/shared_audio'),
  filename: (req, file, cb) => cb(null, `sawit-audio-${Date.now()}${path.extname(file.originalname)}`)
});
const upload = multer({ storage: storage });

const BIRDNET_URL = process.env.BIRDNET_API_URL || 'http://ai_birdnet:8001/analyze/bird';
const ANOMALY_URL = process.env.ANOMALY_API_URL || 'http://ai_anomaly:8002/analyze/anomaly';

// WebSocket Connection Logging
io.on('connection', (socket) => {
    console.log(`📡 Dashboard Client Connected: ${socket.id}`);
    socket.on('disconnect', () => console.log(`❌ Client Disconnected: ${socket.id}`));
});

app.post('/api/telemetry/audio', upload.single('audio'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No audio file' });

    const filename = req.file.filename;
    const deviceId = req.headers['x-device-id'] || 'NODE_01'; 
    res.status(200).json({ message: 'Processing started', filename });

    try {
        const [birdResponse, anomalyResponse] = await Promise.all([
            axios.post(BIRDNET_URL, { filename }).catch(() => ({ data: { birds: [] } })),
            axios.post(ANOMALY_URL, { filename }).catch(() => ({ data: { anomalies: [] } }))
        ]);

        const birdData = birdResponse.data.birds || [];
        const anomalyData = anomalyResponse.data.anomalies || [];

        let statusBahaya = 'AMAN';
        const isThreat = anomalyData.some(a => ['chainsaw', 'elephant', 'gunshot', 'pig', 'animal'].includes(a.type.toLowerCase()) && a.confidence > 0.15);
        if (isThreat) statusBahaya = 'KRITIKAL';

        const queryText = `
            INSERT INTO perkebunan_logs (device_id, filename, bird_analysis, anomaly_analysis, status_bahaya)
            VALUES ($1, $2, $3, $4, $5) RETURNING *
        `;
        const dbResult = await pool.query(queryText, [
            deviceId, filename, JSON.stringify(birdData), JSON.stringify(anomalyData), statusBahaya
        ]);

        // 2. BROADCAST REAL-TIME DATA TO FRONTEND
        io.emit('new_telemetry', dbResult.rows[0]);
        console.log(`🚀 Real-time alert broadcasted to dashboard!`);

    } catch (error) {
        console.error(`❌ Process Error:`, error.message);
    }
});

// We now listen on the 'server' instance, not 'app'
server.listen(PORT, () => console.log(`🚀 Backend w/ WebSockets running on Port ${PORT}`));