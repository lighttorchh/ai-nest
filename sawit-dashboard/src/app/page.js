'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { io } from 'socket.io-client';
import { 
  AlertTriangle, CheckCircle, Activity, Map, 
  Settings, Bell, Search, Target, 
  Bird, Bug, Leaf, ShieldAlert,
  Thermometer, Wind, Droplets, Moon, Sun, Globe
} from 'lucide-react';

// --- ENTERPRISE CONFIGURATION ---
// 1. Map IoT Nodes to Physical Plantation Blocks
const DEVICE_TO_BLOCK = {
  'NODE_01': 'A1', 'NODE_02': 'A2',
  'NODE_03': 'B1', 'NODE_04': 'B2',
  'NODE_05': 'C1', 'NODE_06': 'C2',
};

// Base details for the blocks (metadata)
const BLOCK_METADATA = [
  { id: 'A1', name: 'Block A1 (Mature)' },
  { id: 'A2', name: 'Block A2 (HCV Area)' },
  { id: 'B1', name: 'Block B1 (Immature - TBM)' },
  { id: 'B2', name: 'Block B2 (Mature)' },
  { id: 'C1', name: 'Block C1 (Nursery)' },
  { id: 'C2', name: 'Block C2 (Mature)' },
];

// 2. Business Logic: Operating Hours (06:00 to 18:00)
const isOutOfHours = (timestamp) => {
  const hour = new Date(timestamp).getHours();
  return hour < 6 || hour >= 18;
};

// 3. UTILITY: Safe JSON Parsing (Prevents [object Object] crashes globally)
const safeParseArray = (data) => {
  if (!data) return [];
  if (typeof data === 'string') {
    try { return JSON.parse(data); } catch { return []; }
  }
  return Array.isArray(data) ? data : [];
};

// --- UI COMPONENTS ---
const MiniDonutChart = ({ value, color, label }) => {
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - ((value || 0) / 100) * circumference;

  return (
    <div className="flex flex-col items-center justify-center">
      <div className="relative w-24 h-24 flex items-center justify-center">
        <svg className="transform -rotate-90 w-24 h-24">
          <circle cx="48" cy="48" r={radius} stroke="currentColor" strokeWidth="8" fill="transparent" className="text-slate-700" />
          <circle cx="48" cy="48" r={radius} stroke="currentColor" strokeWidth="8" fill="transparent"
            strokeDasharray={circumference} strokeDashoffset={strokeDashoffset}
            className={`transition-all duration-1000 ease-out ${color}`} />
        </svg>
        <span className="absolute text-xl font-bold text-slate-100">{value}%</span>
      </div>
      <span className="text-xs text-slate-400 mt-2 font-medium tracking-wide uppercase">{label}</span>
    </div>
  );
};

const HorizontalBar = ({ label, value, max, color, icon: Icon }) => (
  <div className="mb-4">
    <div className="flex justify-between text-sm mb-1">
      <span className="flex items-center gap-2 text-slate-300"><Icon size={14} /> {label}</span>
      <span className="text-slate-100 font-bold">{value} events</span>
    </div>
    <div className="w-full bg-slate-700 rounded-full h-2.5">
      <div className={`h-2.5 rounded-full ${color}`} style={{ width: `${Math.min((value / max) * 100, 100)}%` }}></div>
    </div>
  </div>
);

// --- MAIN DASHBOARD ---
export default function Dashboard() {
  const [isMounted, setIsMounted] = useState(false); // Fixes Hydration Mismatch
  const [currentTime, setCurrentTime] = useState(new Date());
  const [logs, setLogs] = useState([]);
  const [systemStatus, setSystemStatus] = useState('Connecting...');
  const [activeBlockId, setActiveBlockId] = useState('ALL'); 

  // 1. Initialization & WebSocket
  useEffect(() => {
    setIsMounted(true); // Tells React the browser is ready
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);

    const fetchHistory = async () => {
      try {
        const res = await fetch('http://localhost:8088/api/v1/dashboard/logs');
        if (res.ok) {
          const historicalData = await res.json();
          setLogs(historicalData);
        }
      } catch (error) {
        console.error("Gagal mengambil history:", error);
      }
    };
    fetchHistory();

    const socket = io('http://localhost:8088');
    socket.on('connect', () => setSystemStatus('Online & Live'));
    socket.on('new_telemetry', (data) => {
      setLogs((prevLogs) => [data, ...prevLogs].slice(0, 500)); 
    });

    return () => {
      clearInterval(timer);
      socket.disconnect();
    };
  }, []);

  // 2. Data Processing Engine (Calculates Block Health based on Real Logs)
  const enrichedBlocks = useMemo(() => {
    return BLOCK_METADATA.map(block => {
      const blockLogs = logs.filter(l => DEVICE_TO_BLOCK[l.device_id] === block.id);
      
      let threats = 0;
      let pests = 0;
      let owls = 0;

      blockLogs.forEach(log => {
        const isNight = isOutOfHours(log.timestamp);
        const anomalies = safeParseArray(log.anomaly_analysis);
        const birds = safeParseArray(log.bird_analysis);

        if (log.status_bahaya === 'KRITIKAL') {
          const type = anomalies[0]?.type?.toLowerCase() || '';
          if (type.includes('pig') || type.includes('animal')) pests++;
          else threats++; 
        }

        if (birds.some(b => b.common_name?.toLowerCase().includes('owl') || b.scientific_name?.toLowerCase().includes('tyto'))) {
          owls++;
        }
      });

      let status = 'safe';
      if (pests > 2 || threats > 0) status = 'warning';
      if (threats > 2 || (threats > 0 && blockLogs.some(l => l.status_bahaya === 'KRITIKAL' && isOutOfHours(l.timestamp)))) {
        status = 'critical'; 
      }

      return { ...block, threats, pests, owls, status, totalEvents: blockLogs.length };
    });
  }, [logs]);

  // 3. Filtered View Logic
  const activeBlockData = activeBlockId === 'ALL' ? null : enrichedBlocks.find(b => b.id === activeBlockId);
  const filteredLogs = activeBlockId === 'ALL' 
    ? logs 
    : logs.filter(l => DEVICE_TO_BLOCK[l.device_id] === activeBlockId);

  // Generate Smart Insight
  const getSmartInsight = () => {
    if (activeBlockId === 'ALL') return {
      title: "Global Overview",
      desc: `Monitoring ${logs.length} total events across all sectors. Select a block on the map to investigate specific micro-climate and security data.`
    };
    
    if (activeBlockData.status === 'critical') return {
      title: `CRITICAL BREACH: ${activeBlockData.name}`,
      desc: "High-severity anomalies detected. If events occurred out-of-hours (Night Breach), dispatch rapid response patrol immediately. Verify asset integrity.",
      color: "text-rose-400"
    };

    if (activeBlockData.pests > activeBlockData.owls) return {
      title: `Ecological Imbalance: ${activeBlockData.name}`,
      desc: `Pest activity (${activeBlockData.pests} events) is outpacing Tyto alba presence (${activeBlockData.owls} events). Consider deploying additional Gupon (Owl Boxes) to this sector to protect yields.`,
      color: "text-amber-400"
    };

    return {
      title: `Optimal State: ${activeBlockData.name}`,
      desc: "Block is operating within safe ecological and security parameters. Owl activity is sufficient to maintain pest control.",
      color: "text-emerald-400"
    };
  };

  const insight = getSmartInsight();

  return (
    <div className="min-h-screen bg-[#060b14] text-slate-300 font-sans p-4 lg:p-6 overflow-hidden flex flex-col">
      
      {/* HEADER */}
      <header className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-6 gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-2xl lg:text-3xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-cyan-500 tracking-tight">
            SAWIT COMMAND CENTER
          </h1>
          <p className="text-sm text-slate-500 uppercase tracking-widest mt-1">Enterprise Acoustic Intelligence</p>
        </div>
        
        <div className="flex flex-wrap items-center gap-4 lg:gap-8">
          <div className="flex items-center gap-3 bg-slate-900/50 px-4 py-2 rounded-lg border border-slate-800 shadow-inner">
            <Thermometer size={16} className="text-rose-400" />
            <span className="text-sm font-semibold">28°C</span>
            <Wind size={16} className="text-cyan-400 ml-2" />
            <span className="text-sm font-semibold">12 km/h</span>
            <Droplets size={16} className="text-blue-400 ml-2" />
            <span className="text-sm font-semibold">85%</span>
          </div>
          <div className="flex items-center gap-2 bg-slate-900/50 px-4 py-2 rounded-lg border border-slate-800">
            <Activity className="text-emerald-500 animate-pulse" size={18} />
            <span className="text-sm font-mono text-emerald-400">{systemStatus}</span>
            <span className="text-slate-600 mx-2">|</span>
            {/* SAFE HYDRATION FOR THE CLOCK */}
            <span suppressHydrationWarning className="text-sm font-mono text-slate-300">
              {isMounted ? currentTime.toLocaleTimeString() : '--:--:--'}
            </span>
          </div>
        </div>
      </header>

      {/* MAIN GRID LAYOUT */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1">
        
        {/* LEFT PANEL: Live Feed & Insights */}
        <div className="lg:col-span-4 flex flex-col gap-6">
          
          {/* Smart Insights Panel */}
          <div className={`bg-gradient-to-br from-slate-900 to-slate-950 border rounded-xl p-5 shadow-lg relative overflow-hidden ${activeBlockData?.status === 'critical' ? 'border-rose-900/50' : 'border-slate-800'}`}>
            <div className={`absolute top-0 left-0 w-1 h-full ${activeBlockData?.status === 'critical' ? 'bg-rose-500' : 'bg-indigo-500'}`}></div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-2">
              <Target size={14} /> AI Decision Engine
            </h2>
            <p className="text-sm leading-relaxed text-slate-200">
              <strong className={`${insight.color} block mb-1 text-base`}>{insight.title}</strong>
              {insight.desc}
            </p>
          </div>

          {/* REAL-TIME TELEMETRY FEED */}
          <div className="bg-slate-900/50 border border-slate-800 rounded-xl flex-1 flex flex-col overflow-hidden shadow-lg">
            <div className="p-4 border-b border-slate-800 bg-slate-900/80 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300">Live Telemetry</h2>
                {activeBlockId !== 'ALL' && (
                  <span className="px-2 py-0.5 bg-indigo-500/20 text-indigo-300 text-xs rounded border border-indigo-500/30">
                    Filtered: {activeBlockId}
                  </span>
                )}
              </div>
              <span className="flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-2 w-2 rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
            </div>
            
            <div className="p-3 flex-1 overflow-y-auto space-y-2 max-h-[550px] custom-scrollbar">
              {filteredLogs.length === 0 ? (
                 <div className="flex flex-col items-center justify-center h-40 text-slate-500">
                    <Activity size={32} className="mb-2 opacity-50" />
                    <p className="text-sm italic">Menunggu data akustik dari {activeBlockId === 'ALL' ? 'lapangan' : `Block ${activeBlockId}`}...</p>
                 </div>
              ) : (
                filteredLogs.map((log, index) => {
                  const anomalies = safeParseArray(log.anomaly_analysis);
                  const birds = safeParseArray(log.bird_analysis);
                  
                  const isKritikal = log.status_bahaya === 'KRITIKAL';
                  const nightBreach = isKritikal && isOutOfHours(log.timestamp);
                  const blockId = DEVICE_TO_BLOCK[log.device_id] || 'UNK';
                  
                  return (
                    <div key={index} className={`p-3 rounded-lg border-l-4 text-sm transition-all hover:bg-slate-800/80 shadow-sm ${
                      nightBreach ? 'bg-rose-950/40 border-rose-500 ring-1 ring-rose-500/50' : 
                      isKritikal ? 'bg-amber-950/20 border-amber-500' : 'bg-emerald-950/10 border-emerald-500'
                    }`}>
                      <div className="flex justify-between items-start mb-1">
                        <div className="flex items-center gap-2">
                           <span className={`font-bold uppercase text-xs ${nightBreach ? 'text-rose-400 animate-pulse' : isKritikal ? 'text-amber-400' : 'text-emerald-400'}`}>
                             {nightBreach ? '🚨 NIGHT BREACH' : isKritikal && anomalies.length > 0 ? anomalies[0].type : birds.length > 0 ? birds[0].common_name : 'Status Aman'}
                           </span>
                           {isOutOfHours(log.timestamp) ? <Moon size={12} className="text-indigo-300" /> : <Sun size={12} className="text-amber-200 opacity-50" />}
                        </div>
                        <span suppressHydrationWarning className="text-[10px] text-slate-500 font-mono">
                          {isMounted ? new Date(log.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit', second:'2-digit'}) : '--:--'}
                        </span>
                      </div>
                      
                      <div className="text-slate-300 mb-2 text-xs line-clamp-1">
                         {nightBreach ? 'Aktivitas ilegal di luar jam operasional kebun!' : isKritikal ? 'Peringatan ancaman keamanan / hama terdeteksi.' : 'Indikator aktivitas ekologi normal.'}
                      </div>
                      
                      <div className="flex justify-between items-center">
                        <div className="flex gap-2">
                          <span className="text-[10px] font-bold px-1.5 py-0.5 bg-slate-900 rounded text-slate-300 border border-slate-700">{log.device_id}</span>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 bg-slate-800 rounded text-indigo-300">{blockId}</span>
                        </div>
                        <span className="text-[10px] text-slate-500">
                           Conf: {isKritikal && anomalies.length > 0 ? (anomalies[0].confidence * 100).toFixed(0) : birds.length > 0 ? (birds[0].confidence * 100).toFixed(0) : 0}%
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* CENTER PANEL: Geospatial Map */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-5 flex-1 relative flex flex-col shadow-lg">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                <Map size={16} className="text-indigo-400" /> Geospatial Analysis
              </h2>
              <button 
                onClick={() => setActiveBlockId('ALL')}
                className={`flex items-center gap-1 text-xs px-3 py-1.5 rounded transition ${activeBlockId === 'ALL' ? 'bg-indigo-600 text-white shadow-md' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}
              >
                <Globe size={12} /> Global View
              </button>
            </div>

            <div className="flex-1 grid grid-cols-2 gap-4">
              {enrichedBlocks.map((block) => (
                <div 
                  key={block.id}
                  onClick={() => setActiveBlockId(block.id)}
                  className={`relative rounded-xl p-4 cursor-pointer transition-all duration-300 flex flex-col justify-between overflow-hidden group
                    ${activeBlockId === block.id ? 'ring-2 ring-indigo-400 scale-[1.03] shadow-lg shadow-indigo-900/20' : 'hover:bg-slate-800/80'}
                    ${block.status === 'critical' ? 'bg-rose-950/20 border border-rose-900/50' : 
                      block.status === 'warning' ? 'bg-amber-950/20 border border-amber-900/50' : 
                      'bg-slate-800/40 border border-slate-700/50'
                    }
                  `}
                >
                  <div className="absolute inset-0 opacity-10 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-slate-400 via-transparent to-transparent group-hover:opacity-20 transition-opacity"></div>
                  
                  <div className="relative z-10 flex justify-between items-start mb-2">
                    <div>
                      <h3 className="font-bold text-lg text-slate-100 drop-shadow-md">{block.id}</h3>
                      <p className="text-[10px] text-slate-400 uppercase tracking-wide">{block.name}</p>
                    </div>
                    {block.status === 'critical' ? <ShieldAlert size={20} className="text-rose-500 animate-pulse drop-shadow-[0_0_8px_rgba(244,63,94,0.8)]" /> : 
                     block.status === 'safe' && block.owls > 0 ? <CheckCircle size={16} className="text-emerald-500/50" /> : null}
                  </div>

                  <div className="relative z-10 grid grid-cols-2 gap-2 mt-auto">
                    <div className="bg-slate-950/60 p-2 rounded border border-slate-800/50 flex flex-col justify-center items-center">
                      <span className="text-[9px] uppercase text-slate-500 mb-0.5">Threats</span>
                      <span className={`text-base font-bold ${block.threats > 0 ? 'text-rose-400' : 'text-slate-400'}`}>{block.threats}</span>
                    </div>
                    <div className="bg-slate-950/60 p-2 rounded border border-slate-800/50 flex flex-col justify-center items-center">
                      <span className="text-[9px] uppercase text-slate-500 mb-0.5">Owls</span>
                      <span className={`text-base font-bold ${block.owls > 0 ? 'text-emerald-400' : 'text-slate-600'}`}>{block.owls}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT PANEL: Analytics & Block Inspector */}
        <div className="lg:col-span-3 flex flex-col gap-6">
          
          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-5 shadow-lg">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300 mb-4 flex items-center gap-2">
              <Search size={16} className="text-indigo-400" /> 
              {activeBlockId === 'ALL' ? 'Global Statistics' : `Block Inspector: ${activeBlockId}`}
            </h2>
            
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3 bg-slate-950/50 rounded-lg border border-slate-800/50">
                <span className="text-sm text-slate-400">Total Events</span>
                <span className="text-sm font-bold text-slate-200">
                  {activeBlockId === 'ALL' ? logs.length : activeBlockData?.totalEvents || 0}
                </span>
              </div>
              
              <div className="pt-2 border-t border-slate-800">
                <HorizontalBar 
                  label="Tyto alba Activity" 
                  value={activeBlockId === 'ALL' ? enrichedBlocks.reduce((acc, curr) => acc + curr.owls, 0) : activeBlockData?.owls || 0} 
                  max={activeBlockId === 'ALL' ? 50 : 10} 
                  color="bg-emerald-500" icon={Bird} 
                />
                <HorizontalBar 
                  label="Wild Boar / Pests" 
                  value={activeBlockId === 'ALL' ? enrichedBlocks.reduce((acc, curr) => acc + curr.pests, 0) : activeBlockData?.pests || 0} 
                  max={activeBlockId === 'ALL' ? 30 : 5} 
                  color="bg-amber-500" icon={Bug} 
                />
                <HorizontalBar 
                  label="Security Breaches" 
                  value={activeBlockId === 'ALL' ? enrichedBlocks.reduce((acc, curr) => acc + curr.threats, 0) : activeBlockData?.threats || 0} 
                  max={activeBlockId === 'ALL' ? 10 : 3} 
                  color="bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.5)]" icon={ShieldAlert} 
                />
              </div>
            </div>
          </div>

          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-5 flex-1 flex flex-col justify-center shadow-lg">
             <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300 mb-6 flex items-center gap-2">
              <Leaf size={16} className="text-emerald-400" /> ISPO Metric Health
            </h2>
            
            {/* Safe data calculations using the new utility */}
            {(() => {
                const total = logs.length || 1; 
                const bio = logs.filter(l => safeParseArray(l.bird_analysis).length > 0).length;
                const pest = logs.filter(l => safeParseArray(l.anomaly_analysis).some(a => a.type?.toLowerCase().includes('pig'))).length;
                const threat = logs.filter(l => safeParseArray(l.anomaly_analysis).some(a => !a.type?.toLowerCase().includes('pig'))).length;
                
                return (
                  <div className="flex justify-around items-center">
                    <MiniDonutChart value={Math.round((bio / total) * 100) || 0} color="text-emerald-500" label="Eco Index" />
                    <MiniDonutChart value={Math.round((pest / total) * 100) || 0} color="text-amber-500" label="Pest Ratio" />
                    <MiniDonutChart value={Math.round((threat / total) * 100) || 0} color="text-rose-500" label="Risk Ratio" />
                  </div>
                );
            })()}
          </div>

        </div>

      </div>
    </div>
  );
}