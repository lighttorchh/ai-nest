const express = require('express');
const { Pool } = require('pg');
const multer = require('multer');
const path = require('path');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 8080;

app.use(express.json());

// 1. Koneksi Database
const pool = new Pool({
  host: process.env.DB_HOST || 'database',
  port: process.env.DB_PORT || 5432,
  user: process.env.DB_USER || 'admin',
  password: process.env.DB_PASS || 'password123',
  database: process.env.DB_NAME || 'sawit_monitoring'
});

// 2. Konfigurasi Penyimpanan File Audio
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, process.env.AUDIO_STORAGE_PATH || '/app/shared_audio');
  },
  filename: (req, file, cb) => {
    cb(null, `sawit-audio-${Date.now()}${path.extname(file.originalname)}`);
  }
});
const upload = multer({ storage: storage });

const BIRDNET_URL = process.env.BIRDNET_API_URL || 'http://ai_birdnet:8001/analyze/bird';
const ANOMALY_URL = process.env.ANOMALY_API_URL || 'http://ai_anomaly:8002/analyze/anomaly';

// 3. Endpoint Penerima Data
app.post('/api/telemetry/audio', upload.single('audio'), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'Tidak ada file audio yang diunggah' });
    }

    const filename = req.file.filename;
    const deviceId = req.headers['x-device-id'] || 'MACBOOK_TEST_DEVICE'; 

    // Kirim respons awal ke pengirim (ESP32/Mac) agar tidak timeout
    res.status(200).json({ 
        message: 'Audio berhasil diterima, analisis AI dimulai.', 
        filename 
    });

    // Proses pipeline AI & Database di Latar Belakang (Asynchronous)
    try {
        console.log(`\n============================ PROSES AI MULAI ============================`);
        console.log(`📥 Berkas masuk: ${filename} dari perangkat: ${deviceId}`);
        console.log(`🤖 Menghubungi mesin AI BirdNET dan Anomaly CNN secara paralel...`);

        // Menembak container AI secara bersamaan
        const [birdResponse, anomalyResponse] = await Promise.all([
            axios.post(BIRDNET_URL, { filename }),
            axios.post(ANOMALY_URL, { filename })
        ]);

        // --- MELIHAT RESPONS ASLI DARI AI WORKER ---
        console.log(`🔹 [RESPONS BIRDNET]:`, JSON.stringify(birdResponse.data));
        console.log(`🔹 [RESPONS ANOMALY]:`, JSON.stringify(anomalyResponse.data));

        const birdData = birdResponse.data.birds || [];
        const anomalyData = anomalyResponse.data.anomalies || [];

        // Logika penentuan status ancaman
        let statusBahaya = 'AMAN';
        const deteksiMaling = anomalyData.some(a => a.type === 'chainsaw' && a.confidence > 0.80);
        if (deteksiMaling) {
            statusBahaya = 'KRITIKAL';
            console.log(`⚠️  [ALARM]: Terdeteksi aktivitas gergaji mesin (Chainsaw) dengan tingkat keyakinan tinggi!`);
        }

        // 4. Menyimpan Hasil ke Database
        console.log(`💾 Menyimpan hasil analisis ke tabel perkebunan_logs...`);
        const queryText = `
            INSERT INTO perkebunan_logs (device_id, filename, bird_analysis, anomaly_analysis, status_bahaya)
            VALUES ($1, $2, $3, $4, $5)
        `;
        await pool.query(queryText, [
            deviceId, 
            filename, 
            JSON.stringify(birdData), 
            JSON.stringify(anomalyData), 
            statusBahaya
        ]);

        console.log(`✅ [SUKSES]: Seluruh proses selesai. Data tersimpan dengan aman.`);
        console.log(`=========================================================================\n`);

    } catch (error) {
        console.error(`❌ [ERROR] Gagal memproses analisis AI:`, error.message);
    }
});

app.listen(PORT, () => {
    console.log(`🚀 Server Node.js berjalan di Port ${PORT}`);
});