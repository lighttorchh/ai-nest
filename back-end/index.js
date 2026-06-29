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

// ============================================================
// ANOMALY RULE ENGINE
// Rules live in Postgres (anomaly_rules) so the security policy
// (which sounds matter, during which hours, at what confidence)
// can change without a redeploy. Cached in memory, refreshed
// periodically so the hot path never blocks on a DB read.
// ============================================================
let ruleCache = new Map();

async function loadRules() {
  try {
    const { rows } = await pool.query('SELECT * FROM anomaly_rules');
    const next = new Map();
    rows.forEach(r => next.set(r.event_type.toLowerCase(), r));
    ruleCache = next;
    console.log(`🔧 Loaded ${ruleCache.size} anomaly rules`);
  } catch (e) {
    console.error('⚠️ Could not load anomaly_rules (will retry):', e.message);
  }
}
loadRules();
setInterval(loadRules, 60_000);

function evaluateAnomalies(anomalyData, timestamp) {
  const hour = new Date(timestamp).getHours();
  const alerts = [];
  let worstSeverity = 'AMAN';

  for (const event of anomalyData) {
    const type = (event.type || '').toLowerCase();
    const rule = ruleCache.get(type);
    if (!rule) continue; // unknown event types are logged but never alerted on
    if (event.confidence < rule.min_confidence) continue;

    const outOfWindow = rule.always_alert ||
      hour < rule.allowed_start_hour || hour >= rule.allowed_end_hour;

    if (!outOfWindow) continue; // e.g. a chainsaw at 2pm is expected work, not an alert

    alerts.push({
      event_type: type,
      severity: rule.severity,
      message: rule.always_alert
        ? `${type} detected (${(event.confidence * 100).toFixed(0)}% confidence) — security risk regardless of time`
        : `${type} detected outside operating hours (${hour}:00) — possible illegal activity`,
      is_night_breach: !rule.always_alert
    });

    if (rule.severity === 'KRITIKAL') worstSeverity = 'KRITIKAL';
    else if (worstSeverity !== 'KRITIKAL' && rule.severity === 'WARNING') worstSeverity = 'WARNING';
  }

  return { alerts, statusBahaya: worstSeverity, isNightBreach: alerts.some(a => a.is_night_breach) };
}

// ============================================================
// WebSocket connection logging
// ============================================================
io.on('connection', (socket) => {
    console.log(`📡 Dashboard client connected: ${socket.id}`);
    socket.on('disconnect', () => console.log(`❌ Client disconnected: ${socket.id}`));
});

// ============================================================
// INGEST: audio upload -> AI analysis -> rule engine -> persist -> broadcast
// ============================================================
app.post('/api/telemetry/audio', upload.single('audio'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No audio file' });

    const filename = req.file.filename;
    const deviceId = req.headers['x-device-id'] || 'NODE_01';
    const recordedAt = new Date(); // server clock is the source of truth for timestamps
    res.status(200).json({ message: 'Processing started', filename });

    const client = await pool.connect();
    try {
        const [birdResponse, anomalyResponse] = await Promise.all([
            axios.post(BIRDNET_URL, { filename }).catch(() => ({ data: { birds: [] } })),
            axios.post(ANOMALY_URL, { filename }).catch(() => ({ data: { anomalies: [] } }))
        ]);

        const birdData = birdResponse.data.birds || [];
        const anomalyData = anomalyResponse.data.anomalies || [];

        const deviceRow = await client.query('SELECT block_id FROM devices WHERE id = $1', [deviceId]);
        const blockId = deviceRow.rows[0]?.block_id;
        if (!blockId) {
            console.error(`❌ Unknown device_id "${deviceId}" — not registered to a block, dropping event`);
            client.release();
            return;
        }

        const { alerts, statusBahaya, isNightBreach } = evaluateAnomalies(anomalyData, recordedAt);

        await client.query('BEGIN');

        const logResult = await client.query(
            `INSERT INTO perkebunan_logs
               (device_id, block_id, filename, bird_analysis, anomaly_analysis, status_bahaya, is_night_breach, recorded_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
            [deviceId, blockId, filename, JSON.stringify(birdData), JSON.stringify(anomalyData), statusBahaya, isNightBreach, recordedAt]
        );
        const log = logResult.rows[0];

        const savedAlerts = [];
        for (const a of alerts) {
            const r = await client.query(
                `INSERT INTO alerts (log_id, block_id, device_id, event_type, severity, message)
                 VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
                [log.id, blockId, deviceId, a.event_type, a.severity, a.message]
            );
            savedAlerts.push(r.rows[0]);
        }

        await client.query('COMMIT');

        io.emit('new_telemetry', log);
        savedAlerts.forEach(a => io.emit('new_alert', a));
        if (savedAlerts.length) console.log(`🚨 ${savedAlerts.length} alert(s) raised for ${deviceId} (${blockId})`);

    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        console.error(`❌ Process error:`, error.message);
    } finally {
        client.release();
    }
});

// ============================================================
// READ: dashboard initial load (recent activity, all blocks)
// ============================================================
app.get('/api/v1/dashboard/logs', async (req, res) => {
    const limit = Math.min(parseInt(req.query.limit) || 200, 1000);
    try {
        const result = await pool.query(
            `SELECT * FROM perkebunan_logs ORDER BY recorded_at DESC LIMIT $1`,
            [limit]
        );
        res.json(result.rows);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ============================================================
// READ: block list with live summary counts
// ============================================================
app.get('/api/v1/blocks', async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT b.id, b.name, b.block_type, b.hectares,
                   COUNT(l.id) AS total_events,
                   COUNT(l.id) FILTER (WHERE l.status_bahaya = 'KRITIKAL') AS threats,
                   COUNT(l.id) FILTER (WHERE l.status_bahaya = 'WARNING') AS warnings
            FROM blocks b
            LEFT JOIN perkebunan_logs l ON l.block_id = b.id
            GROUP BY b.id ORDER BY b.id
        `);
        res.json(result.rows);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ============================================================
// READ: paginated, persisted logs for ONE block (fixes the
// "clicking a block shows nothing on a fresh tab" gap)
// ============================================================
app.get('/api/v1/blocks/:blockId/logs', async (req, res) => {
    const { blockId } = req.params;
    const limit = Math.min(parseInt(req.query.limit) || 200, 1000);
    const before = req.query.before || new Date().toISOString();
    try {
        const result = await pool.query(
            `SELECT * FROM perkebunan_logs
             WHERE block_id = $1 AND recorded_at < $2
             ORDER BY recorded_at DESC LIMIT $3`,
            [blockId, before, limit]
        );
        res.json(result.rows);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ============================================================
// READ: geospatial analytics — day / month / year aggregation
// Reads from logs_daily_rollup so this stays fast as raw log
// volume grows into the millions.
// ============================================================
app.get('/api/v1/dashboard/analytics', async (req, res) => {
    const { timeframe = 'day', block_id = 'ALL' } = req.query;
    const trunc = { day: 'day', month: 'month', year: 'year' }[timeframe] || 'day';

    const query = `
        SELECT
            DATE_TRUNC($1, day) AS period,
            block_id,
            status_bahaya,
            SUM(event_count)::int AS event_count
        FROM logs_daily_rollup
        WHERE ($2 = 'ALL' OR block_id = $2)
        GROUP BY period, block_id, status_bahaya
        ORDER BY period DESC, block_id;
    `;

    try {
        const result = await pool.query(query, [trunc, block_id]);
        res.json(result.rows);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ============================================================
// READ: active alert feed
// ============================================================
app.get('/api/v1/alerts', async (req, res) => {
    const ackFilter = req.query.ack === 'true' ? true : req.query.ack === 'false' ? false : null;
    const limit = Math.min(parseInt(req.query.limit) || 100, 500);
    try {
        const result = await pool.query(
            ackFilter === null
              ? `SELECT * FROM alerts ORDER BY created_at DESC LIMIT $1`
              : `SELECT * FROM alerts WHERE acknowledged = $2 ORDER BY created_at DESC LIMIT $1`,
            ackFilter === null ? [limit] : [limit, ackFilter]
        );
        res.json(result.rows);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.patch('/api/v1/alerts/:id/ack', async (req, res) => {
    try {
        const result = await pool.query(
            `UPDATE alerts SET acknowledged = true WHERE id = $1 RETURNING *`,
            [req.params.id]
        );
        res.json(result.rows[0]);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

server.listen(PORT, () => console.log(`🚀 Backend w/ WebSockets running on Port ${PORT}`));