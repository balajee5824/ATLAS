import React, { useState } from 'react';
import { Chip } from './Chip';

interface DemoModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DemoModal: React.FC<DemoModalProps> = ({ isOpen, onClose }) => {
  const presets = [
    {
      name: 'AWS Migration Playbook',
      country: 'Singapore (HQ)',
      owner: 'Geraldine Viji Cruz Xavio · Strategy',
      docRef: 'ATLAS-CAT-B · v3.2',
      verifiedUntil: '2027-03-15',
      status: 'VERIFIED',
      score: '99.4%',
      latency: '52ms',
      connections: 14,
    },
    {
      name: 'APAC FinOps Blueprint',
      country: 'Malaysia (KL Hub)',
      owner: 'Sivakumar Kalyanaraman · Finance',
      docRef: 'ATLAS-CAT-C · v2.1',
      verifiedUntil: '2027-02-20',
      status: 'VERIFIED',
      score: '98.8%',
      latency: '61ms',
      connections: 19,
    },
    {
      name: 'Managed Security Runbook',
      country: 'India (CoE)',
      owner: 'Sri Rajalingam · Technology',
      docRef: 'ATLAS-CAT-D · v4.0',
      verifiedUntil: '2027-04-01',
      status: 'VERIFIED',
      score: '99.1%',
      latency: '48ms',
      connections: 16,
    },
  ];

  const [selectedPreset, setSelectedPreset] = useState(presets[0]);
  const [activeTab, setActiveTab] = useState<'graph' | 'audit' | 'raw'>('graph');

  if (!isOpen) return null;

  const handleResolve = (preset: typeof presets[0]) => {
    setSelectedPreset(preset);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
      <div className="relative w-full max-w-3xl bg-[#141212] text-white rounded-3xl p-5 sm:p-8 border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[90vh] max-h-[90dvh] my-auto">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 sm:top-5 sm:right-5 w-10 h-10 sm:w-8 sm:h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-neutral-400 hover:text-white cursor-pointer transition-colors"
          aria-label="Close demo"
        >
          ✕
        </button>

        {/* Modal Header */}
        <div className="mb-6">
          <div className="flex items-center gap-2">
            <span className="text-xs uppercase tracking-wider text-[#ea7a3c] font-mono-identia">
              Interactive Preview
            </span>
            <Chip variant="right-side" className="text-white bg-white/10 text-[10px]">
              1CH ATLAS
            </Chip>
          </div>
          <h3 className="text-2xl font-medium tracking-tight text-white mt-1">
            1CH ATLAS Knowledge Resolution Engine
          </h3>
          <p className="text-xs text-neutral-400 mt-1">
            Verified enterprise knowledge lookup with citation provenance across 1CloudHub regional offices.
          </p>
        </div>

        {/* Preset Selector */}
        <div className="flex flex-wrap gap-2 mb-6">
          {presets.map((p) => (
            <button
              key={p.name}
              onClick={() => handleResolve(p)}
              className={`px-3 py-1.5 rounded-full text-xs font-mono-identia transition-all cursor-pointer ${
                selectedPreset.name === p.name
                  ? 'bg-white text-black font-semibold'
                  : 'bg-white/5 text-neutral-400 hover:bg-white/10 hover:text-white border border-white/10'
              }`}
            >
              {p.name} ({p.country.split(' ')[0]})
            </button>
          ))}
        </div>

        {/* Resolution Results Card */}
        <div className="flex-1 overflow-y-auto space-y-4 pr-1">
          {/* Status Bar */}
          <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-3 h-3 rounded-full bg-emerald-500 animate-pulse" />
              <div>
                <div className="text-sm font-medium text-white">{selectedPreset.name}</div>
                <div className="text-xs text-neutral-400 font-mono-identia">{selectedPreset.country}</div>
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs font-mono-identia">
              <div>
                <span className="text-neutral-500">Latency: </span>
                <span className="text-emerald-400 font-semibold">{selectedPreset.latency}</span>
              </div>
              <div>
                <span className="text-neutral-500">Citation Match: </span>
                <span className="text-[#f3c873] font-semibold">{selectedPreset.score}</span>
              </div>
              <div>
                <span className="text-neutral-500">Links: </span>
                <span className="text-white">{selectedPreset.connections} refs</span>
              </div>
            </div>
          </div>

          {/* Tab buttons */}
          <div className="flex gap-2 border-b border-white/10 pb-2 text-xs font-mono-identia">
            <button
              onClick={() => setActiveTab('graph')}
              className={`px-3 py-1 rounded-md transition-colors ${
                activeTab === 'graph' ? 'bg-white/15 text-white' : 'text-neutral-400 hover:text-white'
              }`}
            >
              Knowledge Graph
            </button>
            <button
              onClick={() => setActiveTab('audit')}
              className={`px-3 py-1 rounded-md transition-colors ${
                activeTab === 'audit' ? 'bg-white/15 text-white' : 'text-neutral-400 hover:text-white'
              }`}
            >
              Governance Log
            </button>
            <button
              onClick={() => setActiveTab('raw')}
              className={`px-3 py-1 rounded-md transition-colors ${
                activeTab === 'raw' ? 'bg-white/15 text-white' : 'text-neutral-400 hover:text-white'
              }`}
            >
              JSON Response
            </button>
          </div>

          {/* Tab Contents */}
          {activeTab === 'graph' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono-identia">
              <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/5 space-y-1">
                <span className="text-neutral-500 text-[10px] uppercase">Taxonomy &amp; Version</span>
                <div className="text-white font-medium">{selectedPreset.docRef}</div>
                <div className="text-[11px] text-emerald-400">Official Published Version</div>
              </div>

              <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/5 space-y-1">
                <span className="text-neutral-500 text-[10px] uppercase">Document Owner</span>
                <div className="text-white font-medium">{selectedPreset.owner}</div>
                <div className="text-[11px] text-neutral-400">90-Day Review Cycle Active</div>
              </div>

              <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/5 space-y-1">
                <span className="text-neutral-500 text-[10px] uppercase">Verified Until</span>
                <div className="text-white font-medium">{selectedPreset.verifiedUntil}</div>
                <div className="text-[11px] text-neutral-400">Approved by Knowledge Operations</div>
              </div>

              <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/5 space-y-1">
                <span className="text-neutral-500 text-[10px] uppercase">Source Consolidation</span>
                <div className="text-[#ea7a3c] font-medium">Single Canonical Asset</div>
                <div className="text-[11px] text-neutral-400">Prior Versions Archived</div>
              </div>
            </div>
          )}

          {activeTab === 'audit' && (
            <div className="p-4 rounded-xl bg-black/40 border border-white/5 space-y-2 text-xs font-mono-identia">
              <div className="flex justify-between text-neutral-400 border-b border-white/10 pb-1">
                <span>EVENT</span>
                <span>SOURCE SYSTEM</span>
                <span>STATUS</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-white">Connector Sync</span>
                <span className="text-neutral-400">SharePoint Online</span>
                <span className="text-emerald-400">Indexed</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-white">Peer &amp; Governance Review</span>
                <span className="text-neutral-400">1CH ATLAS Workflow</span>
                <span className="text-emerald-400">Approved</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-white">Regional Localization Check</span>
                <span className="text-neutral-400">{selectedPreset.country}</span>
                <span className="text-emerald-400">Verified</span>
              </div>
            </div>
          )}

          {activeTab === 'raw' && (
            <pre className="p-4 rounded-xl bg-black border border-white/10 text-[11px] font-mono text-emerald-400 overflow-x-auto">
{JSON.stringify(
  {
    status: 200,
    verified: true,
    asset_title: selectedPreset.name,
    country: selectedPreset.country,
    citation_confidence: parseFloat(selectedPreset.score) / 100,
    latency_ms: parseInt(selectedPreset.latency),
    governance: {
      owner: selectedPreset.owner,
      reference: selectedPreset.docRef,
      verified_until: selectedPreset.verifiedUntil,
    },
  },
  null,
  2
)}
            </pre>
          )}
        </div>

        {/* Footer */}
        <div className="mt-6 pt-4 border-t border-white/10 flex items-center justify-between">
          <span className="text-xs text-neutral-500 font-mono-identia">
            1CH ATLAS Governed Retrieval · Grounded Citations Only
          </span>
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-full bg-white text-black text-xs font-medium hover:bg-neutral-200 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
