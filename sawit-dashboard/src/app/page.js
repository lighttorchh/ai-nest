'use client';

import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { AlertTriangle, CheckCircle, Activity } from 'lucide-react';

export default function Dashboard() {
  const [logs, setLogs] = useState([]);
  const [systemStatus, setSystemStatus] = useState('Connecting...');

  useEffect(() => {
    // 1. FETCH HISTORICAL DATA ON LOAD
    const fetchHistory = async () => {
      try {
        const res = await fetch('http://localhost:8088/api/v1/dashboard/logs');
        if (res.ok) {
          const historicalData = await res.json();
          setLogs(historicalData);
        }
      } catch (error) {
        console.error("Failed to fetch history:", error);
      }
    };
    
    fetchHistory();

    // 2. CONNECT WEBSOCKET FOR REAL-TIME UPDATES
    const socket = io('http://localhost:8088');

    socket.on('connect', () => {
      setSystemStatus('Connected & Live');
    });

    socket.on('new_telemetry', (data) => {
      // Add new data to the top, keeping the historical data below it
      setLogs((prevLogs) => [data, ...prevLogs].slice(0, 100)); 
    });

    return () => socket.disconnect();
  }, []);

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 p-8 font-sans">
      <header className="flex justify-between items-center mb-8 border-b border-slate-700 pb-4">
        <div>
          <h1 className="text-3xl font-bold text-emerald-400">Sawit Command Center</h1>
          <p className="text-slate-400">Acoustic AI Monitoring System</p>
        </div>
        <div className="flex items-center gap-2">
          <Activity className="text-emerald-400 animate-pulse" />
          <span className="text-sm text-slate-300">Status: {systemStatus}</span>
        </div>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="col-span-1 md:col-span-2 bg-slate-800 rounded-xl p-6 border border-slate-700 shadow-lg">
          <h2 className="text-xl font-semibold mb-4 border-b border-slate-700 pb-2">Live & Historical Telemetry</h2>
          
          <div className="space-y-4 max-h-[600px] overflow-y-auto pr-2">
            {logs.length === 0 ? (
              <p className="text-slate-500 italic">Loading data from database...</p>
            ) : (
              logs.map((log, index) => {
                const anomalies = typeof log.anomaly_analysis === 'string' ? JSON.parse(log.anomaly_analysis) : (log.anomaly_analysis || []);
                const birds = typeof log.bird_analysis === 'string' ? JSON.parse(log.bird_analysis) : (log.bird_analysis || []);

                return (
                  <div key={index} className={`p-4 rounded-lg flex items-start gap-4 ${log.status_bahaya === 'KRITIKAL' ? 'bg-red-900/30 border-l-4 border-red-500' : 'bg-emerald-900/20 border-l-4 border-emerald-500'}`}>
                    {log.status_bahaya === 'KRITIKAL' ? <AlertTriangle className="text-red-500 mt-1" size={24} /> : <CheckCircle className="text-emerald-500 mt-1" size={24} />}
                    <div className="flex-1">
                      <div className="flex justify-between">
                        <strong className="text-lg">{log.device_id}</strong>
                        <span className="text-xs text-slate-400">{new Date(log.timestamp).toLocaleString()}</span>
                      </div>
                      <div className="mt-2 text-sm text-slate-300">
                        {log.status_bahaya === 'KRITIKAL' && anomalies.length > 0 && (
                          <p className="text-red-300 font-semibold mb-1">⚠️ Threat: {anomalies[0]?.type?.toUpperCase()} ({(anomalies[0]?.confidence * 100).toFixed(1)}%)</p>
                        )}
                        {birds.length > 0 && (
                          <p className="text-blue-300">🐦 Wildlife: {birds[0]?.common_name}</p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="bg-slate-800 rounded-xl p-6 border border-slate-700 shadow-lg">
          <h2 className="text-xl font-semibold mb-4 border-b border-slate-700 pb-2">Analytics</h2>
          <p className="text-sm text-slate-400">Total Records: {logs.length}</p>
          {/* We will add Recharts here next */}
        </div>
      </div>
    </div>
  );
}