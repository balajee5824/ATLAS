import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Expand,
  ExternalLink,
  Eye,
  FileText,
  FolderKanban,
  GitBranch,
  Layers,
  Maximize2,
  Network,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  User,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  EnterpriseKnowledgeGraph,
  HubCollection,
  HubDealKit,
  HubDocument,
  KnowledgeGraphEdgeType,
  KnowledgeGraphNode,
  KnowledgeGraphNodeType,
} from '../types';
import {
  buildEnterpriseKnowledgeGraph,
  formatRepositoryLabel,
  getNodeNeighborhood,
} from '../../utils/knowledgeGraph';
import { hubApi } from '../api';
import { isLiveExternalSourceUrl } from '../sourceMeta';

interface KnowledgeGraphExplorerProps {
  documents: HubDocument[];
  collections: HubCollection[];
  dealKits?: HubDealKit[];
  initialFocusDocId?: number | null;
  previewMode?: boolean;
  onOpenDocument: (docId: number, mode: 'doc-preview' | 'doc-details') => void;
  onAskAi?: (prompt: string) => void;
}

const NODE_STYLE: Record<
  KnowledgeGraphNodeType,
  { label: string; fill: string; stroke: string; badgeText: string; radius: number }
> = {
  repository: {
    label: 'Repository',
    fill: '#0F172A',
    stroke: '#2F55FA',
    badgeText: '#FFFFFF',
    radius: 22,
  },
  document: {
    label: 'Document',
    fill: '#FFFFFF',
    stroke: '#2F55FA',
    badgeText: '#1E293B',
    radius: 16,
  },
  entity: {
    label: 'Entity',
    fill: '#FEF3C7',
    stroke: '#D97706',
    badgeText: '#92400E',
    radius: 15,
  },
  topic: {
    label: 'Topic',
    fill: '#CCFBF1',
    stroke: '#0D9488',
    badgeText: '#115E59',
    radius: 13,
  },
  person: {
    label: 'Person',
    fill: '#EDE9FE',
    stroke: '#7C3AED',
    badgeText: '#5B21B6',
    radius: 14,
  },
  project: {
    label: 'Project',
    fill: '#FFE4E6',
    stroke: '#E11D48',
    badgeText: '#9F1239',
    radius: 17,
  },
};

const REPO_ACCENT: Record<string, string> = {
  knowledge_library: '#2F55FA',
  sharepoint: '#0F766E',
  google_drive: '#EA580C',
  onedrive: '#0284C7',
  slack: '#7C3AED',
  teams: '#4F46E5',
  gmail: '#DC2626',
  outlook: '#0369A1',
  confluence: '#2563EB',
  jira: '#1D4ED8',
  figma: '#DB2777',
};

function getRepoAccent(sourceApp?: string): string {
  if (!sourceApp) return '#2F55FA';
  return REPO_ACCENT[sourceApp.toLowerCase()] || '#475569';
}

function getEdgeStyle(type: KnowledgeGraphEdgeType): {
  stroke: string;
  dash?: string;
  width: number;
  label: string;
} {
  switch (type) {
    case 'cross_repo_related':
      return { stroke: '#2F55FA', dash: '5 4', width: 2, label: 'Cross-Repository Link' };
    case 'localized_from':
    case 'version_variant':
      return { stroke: '#059669', dash: '4 3', width: 1.8, label: 'Lineage / Localization' };
    case 'references_entity':
      return { stroke: '#D97706', width: 1.35, label: 'Shared Entity' };
    case 'part_of_project':
      return { stroke: '#E11D48', width: 1.35, label: 'Project / Collection' };
    case 'authored_by':
    case 'reviewed_by':
    case 'approved_by':
    case 'mentions_person':
      return { stroke: '#8B5CF6', width: 1.15, label: 'People & Ownership' };
    case 'belongs_to_repo':
      return { stroke: '#94A3B8', width: 1.1, label: 'Repository Index' };
    default:
      return { stroke: '#CBD5E1', width: 1.1, label: 'Topic Connection' };
  }
}

interface PositionedNode {
  node: KnowledgeGraphNode;
  x: number;
  y: number;
}

function computeDeterministicLayout(
  nodes: KnowledgeGraphNode[],
  edges: Array<{ source: string; target: string; weight: number }>,
  focusNodeId: string | null,
  width = 1100,
  height = 680,
): Map<string, PositionedNode> {
  const positions = new Map<string, PositionedNode>();
  if (nodes.length === 0) return positions;

  const cx = width / 2;
  const cy = height / 2;

  const posArr = nodes.map((node, idx) => {
    if (focusNodeId && node.id === focusNodeId) {
      return { node, x: cx, y: cy, vx: 0, vy: 0, fixed: true };
    }
    const typeRingOffset: Record<KnowledgeGraphNodeType, number> = {
      repository: 250,
      project: 195,
      entity: 165,
      topic: 215,
      person: 270,
      document: 225,
    };
    const baseRadius = focusNodeId ? 175 + (idx % 3) * 65 : typeRingOffset[node.type] ?? 210;
    const angle = (idx / Math.max(1, nodes.length)) * Math.PI * 2 + (idx % 5) * 0.21;
    return {
      node,
      x: cx + Math.cos(angle) * baseRadius,
      y: cy + Math.sin(angle) * (baseRadius * 0.78),
      vx: 0,
      vy: 0,
      fixed: false,
    };
  });

  const indexById = new Map<string, number>();
  posArr.forEach((p, idx) => indexById.set(p.node.id, idx));

  const iterations = Math.min(85, Math.max(40, Math.round(4500 / Math.max(12, posArr.length))));
  const repulsion = posArr.length > 70 ? 2200 : 3400;
  const idealEdgeLen = posArr.length > 70 ? 118 : 138;

  for (let step = 0; step < iterations; step++) {
    // Repulsion between nearby nodes
    for (let i = 0; i < posArr.length; i++) {
      const a = posArr[i];
      for (let j = i + 1; j < posArr.length; j++) {
        const b = posArr[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const distSq = dx * dx + dy * dy + 0.01;
        if (distSq > 90000) continue;
        const dist = Math.sqrt(distSq);
        const force = repulsion / distSq;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        if (!a.fixed) {
          a.vx += fx;
          a.vy += fy;
        }
        if (!b.fixed) {
          b.vx -= fx;
          b.vy -= fy;
        }
      }
    }

    // Spring attraction along edges
    for (const edge of edges) {
      const ia = indexById.get(edge.source);
      const ib = indexById.get(edge.target);
      if (ia === undefined || ib === undefined) continue;
      const a = posArr[ia];
      const b = posArr[ib];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const pull = (dist - idealEdgeLen) * 0.045 * Math.min(2, edge.weight || 1);
      const fx = (dx / dist) * pull;
      const fy = (dy / dist) * pull;
      if (!a.fixed) {
        a.vx += fx;
        a.vy += fy;
      }
      if (!b.fixed) {
        b.vx -= fx;
        b.vy -= fy;
      }
    }

    // Gentle center gravity + damping + bounds
    for (const p of posArr) {
      if (p.fixed) continue;
      p.vx = (p.vx + (cx - p.x) * 0.012) * 0.72;
      p.vy = (p.vy + (cy - p.y) * 0.014) * 0.72;
      p.x = Math.max(70, Math.min(width - 70, p.x + p.vx));
      p.y = Math.max(58, Math.min(height - 58, p.y + p.vy));
    }
  }

  for (const p of posArr) {
    positions.set(p.node.id, { node: p.node, x: p.x, y: p.y });
  }
  return positions;
}

function renderNodeIcon(type: KnowledgeGraphNodeType, className: string) {
  switch (type) {
    case 'repository':
      return <Building2 className={className} />;
    case 'entity':
      return <Sparkles className={className} />;
    case 'topic':
      return <Tag className={className} />;
    case 'person':
      return <User className={className} />;
    case 'project':
      return <FolderKanban className={className} />;
    default:
      return <FileText className={className} />;
  }
}

export const KnowledgeGraphExplorer: React.FC<KnowledgeGraphExplorerProps> = ({
  documents,
  collections,
  dealKits = [],
  initialFocusDocId = null,
  previewMode = false,
  onOpenDocument,
  onAskAi,
}) => {
  const [serverGraph, setServerGraph] = useState<EnterpriseKnowledgeGraph | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [repoFilter, setRepoFilter] = useState<string>('all');
  const [enabledTypes, setEnabledTypes] = useState<Record<KnowledgeGraphNodeType, boolean>>({
    document: true,
    repository: true,
    entity: true,
    topic: true,
    person: true,
    project: true,
  });
  const [crossRepoOnly, setCrossRepoOnly] = useState(false);
  const [showFullNetwork, setShowFullNetwork] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    initialFocusDocId ? `doc:${initialFocusDocId}` : null,
  );
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hopDepth, setHopDepth] = useState<1 | 2>(1);

  // Pan & Zoom state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number } | null>(
    null,
  );

  // Local client graph stays continuously synced as documents/collections update
  const clientGraph = useMemo(
    () =>
      buildEnterpriseKnowledgeGraph({
        documents,
        collections,
        dealKits,
      }),
    [documents, collections, dealKits],
  );

  useEffect(() => {
    if (previewMode) {
      setServerGraph(null);
      return;
    }
    let cancelled = false;
    hubApi
      .getKnowledgeGraph()
      .then((res) => {
        if (!cancelled && res.graph) setServerGraph(res.graph);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [previewMode, documents.length, collections.length]);

  useEffect(() => {
    if (initialFocusDocId) {
      setSelectedNodeId(`doc:${initialFocusDocId}`);
      setHopDepth(1);
      setPan({ x: 0, y: 0 });
      setZoom(1.05);
    }
  }, [initialFocusDocId]);

  const activeGraph = serverGraph ?? clientGraph;

  const availableRepos = useMemo(
    () =>
      Array.from(
        new Set(
          activeGraph.nodes
            .filter((n) => n.type === 'document' && n.sourceApp)
            .map((n) => n.sourceApp!),
        ),
      ).sort(),
    [activeGraph.nodes],
  );

  // Auto-select the highest-connected cross-repo entity or doc if nothing is focused yet
  const selectedNode = useMemo(
    () => activeGraph.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [activeGraph.nodes, selectedNodeId],
  );

  const selectedNeighborhood = useMemo(() => {
    if (!selectedNodeId) return null;
    return getNodeNeighborhood(activeGraph, selectedNodeId, hopDepth);
  }, [activeGraph, selectedNodeId, hopDepth]);

  const { visibleNodes, visibleEdges, matchedSearchIds } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchedIds = new Set<string>();
    if (q) {
      for (const n of activeGraph.nodes) {
        const hay = `${n.label} ${n.sublabel || ''} ${n.description || ''} ${n.country || ''} ${n.industry || ''} ${n.serviceLine || ''} ${n.ownerName || ''}`.toLowerCase();
        if (hay.includes(q)) matchedIds.add(n.id);
      }
    }

    // Filter candidate nodes by type & repository
    const passesFilters = (n: KnowledgeGraphNode): boolean => {
      if (!enabledTypes[n.type]) return false;
      if (repoFilter !== 'all') {
        if (n.type === 'document' && n.sourceApp !== repoFilter) return false;
        if (n.type === 'repository' && n.sourceApp !== repoFilter) return false;
      }
      return true;
    };

    let scopedIds = new Set<string>();

    if (selectedNeighborhood && selectedNodeId) {
      // Focus on selected node's expanded neighborhood + top repositories
      for (const id of selectedNeighborhood.nodeIds) scopedIds.add(id);
      if (showFullNetwork) {
        for (const n of activeGraph.nodes) scopedIds.add(n.id);
      }
    } else if (q) {
      // Show matching nodes + their immediate 1-hop connections
      for (const id of matchedIds) scopedIds.add(id);
      for (const e of activeGraph.edges) {
        if (matchedIds.has(e.source) || matchedIds.has(e.target)) {
          scopedIds.add(e.source);
          scopedIds.add(e.target);
        }
      }
    } else if (showFullNetwork) {
      for (const n of activeGraph.nodes) scopedIds.add(n.id);
    } else {
      // Default balanced view: all repositories, projects, top entities, and high-connectivity cross-repo docs
      const cap = crossRepoOnly ? 90 : 88;
      const crossRepoDocIds = new Set<string>();
      for (const e of activeGraph.edges) {
        if (e.crossRepository) {
          crossRepoDocIds.add(e.source);
          crossRepoDocIds.add(e.target);
        }
      }
      const prioritized = [...activeGraph.nodes].sort((a, b) => {
        const scoreNode = (n: KnowledgeGraphNode) => {
          if (n.type === 'repository') return 500 + n.degree;
          if (n.type === 'project') return 350 + n.degree;
          if (n.type === 'entity') return 300 + n.degree;
          if (n.type === 'document' && crossRepoDocIds.has(n.id)) return 240 + n.degree;
          return n.degree;
        };
        return scoreNode(b) - scoreNode(a);
      });
      for (const n of prioritized) {
        if (!passesFilters(n)) continue;
        if (crossRepoOnly && n.type === 'document' && !crossRepoDocIds.has(n.id)) continue;
        scopedIds.add(n.id);
        if (scopedIds.size >= cap) break;
      }
    }

    const filteredNodeList = activeGraph.nodes.filter(
      (n) => scopedIds.has(n.id) && (n.id === selectedNodeId || passesFilters(n)),
    );
    const finalNodeSet = new Set(filteredNodeList.map((n) => n.id));

    const filteredEdgeList = activeGraph.edges.filter((e) => {
      if (!finalNodeSet.has(e.source) || !finalNodeSet.has(e.target)) return false;
      if (crossRepoOnly && !e.crossRepository && e.type !== 'references_entity' && e.type !== 'part_of_project') {
        return false;
      }
      return true;
    });

    return {
      visibleNodes: filteredNodeList,
      visibleEdges: filteredEdgeList,
      matchedSearchIds: matchedIds,
    };
  }, [
    activeGraph,
    searchQuery,
    repoFilter,
    enabledTypes,
    crossRepoOnly,
    showFullNetwork,
    selectedNeighborhood,
    selectedNodeId,
  ]);

  const layoutMap = useMemo(
    () => computeDeterministicLayout(visibleNodes, visibleEdges, selectedNodeId),
    [visibleNodes, visibleEdges, selectedNodeId],
  );

  const activeFocusId = hoveredNodeId || selectedNodeId;
  const activeFocusSet = useMemo(() => {
    if (!activeFocusId) return null;
    const set = new Set<string>([activeFocusId]);
    for (const e of visibleEdges) {
      if (e.source === activeFocusId) set.add(e.target);
      if (e.target === activeFocusId) set.add(e.source);
    }
    return set;
  }, [activeFocusId, visibleEdges]);

  const handleToggleType = (t: KnowledgeGraphNodeType) => {
    setEnabledTypes((prev) => ({ ...prev, [t]: !prev[t] }));
  };

  const handleWheel: React.WheelEventHandler<SVGSVGElement> = (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    setZoom((z) => Number(Math.max(0.35, Math.min(2.5, z * factor)).toFixed(2)));
  };

  const handlePointerDown: React.PointerEventHandler<SVGSVGElement> = (e) => {
    if ((e.target as HTMLElement).closest('[data-graph-node="true"]')) return;
    setIsPanning(true);
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  const handlePointerMove: React.PointerEventHandler<SVGSVGElement> = (e) => {
    if (!isPanning || !panStartRef.current) return;
    const dx = e.clientX - panStartRef.current.clientX;
    const dy = e.clientY - panStartRef.current.clientY;
    setPan({ x: panStartRef.current.panX + dx, y: panStartRef.current.panY + dy });
  };

  const handlePointerUp = () => {
    setIsPanning(false);
    panStartRef.current = null;
  };

  const resetViewport = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const quickEntities = useMemo(
    () =>
      activeGraph.nodes
        .filter((n) => n.type === 'entity' || n.type === 'project')
        .slice(0, 6),
    [activeGraph.nodes],
  );

  return (
    <div className="space-y-4">
      {/* Graph Summary & Controls Bar */}
      <div className="bg-white rounded-2xl border border-black/10 p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Network className="w-4 h-4 text-[#2F55FA]" />
              <h2 className="text-sm font-semibold text-black">
                Enterprise Knowledge Graph
              </h2>
            </div>
            <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
              {activeGraph.stats.documentCount} documents · {activeGraph.stats.repositoryCount} repositories ·{' '}
              {activeGraph.stats.entityCount} entities · {activeGraph.stats.personCount} people ·{' '}
              {activeGraph.stats.crossRepoEdgeCount} cross-repository connections
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setCrossRepoOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium transition-colors cursor-pointer ${
                crossRepoOnly
                  ? 'bg-[#EEF2FF] border-[#2F55FA]/40 text-[#2F55FA]'
                  : 'bg-white border-black/10 text-neutral-700 hover:bg-[#f4f2f1]'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>Cross-Repo Links</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedNodeId(null);
                setShowFullNetwork((v) => !v);
                resetViewport();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium transition-colors cursor-pointer ${
                showFullNetwork && !selectedNodeId
                  ? 'bg-[#EEF2FF] border-[#2F55FA]/40 text-[#2F55FA]'
                  : 'bg-white border-black/10 text-neutral-700 hover:bg-[#f4f2f1]'
              }`}
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>{showFullNetwork ? 'Focused Map' : 'Full Network'}</span>
            </button>
          </div>
        </div>

        {/* Search + Repository + Node Type Filters */}
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search graph nodes by document, entity (e.g. SOC 2, Bedrock), person, topic, or project..."
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#f4f2f1] border border-black/10 text-xs text-black focus:outline-none focus:bg-white focus:border-black"
            />
          </div>

          <select
            value={repoFilter}
            onChange={(e) => setRepoFilter(e.target.value)}
            aria-label="Filter graph by repository"
            className="px-3 py-2 rounded-lg border border-black/10 bg-white text-xs text-black"
          >
            <option value="all">All Repositories ({availableRepos.length})</option>
            {availableRepos.map((repo) => (
              <option key={repo} value={repo}>
                {formatRepositoryLabel(repo)}
              </option>
            ))}
          </select>
        </div>

        {/* Interactive Node Type Toggles & Quick Focus Hubs */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {(Object.keys(NODE_STYLE) as KnowledgeGraphNodeType[]).map((nodeType) => {
              const style = NODE_STYLE[nodeType];
              const active = enabledTypes[nodeType];
              return (
                <button
                  key={nodeType}
                  type="button"
                  onClick={() => handleToggleType(nodeType)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-white border-black/15 text-black font-medium'
                      : 'bg-[#f4f2f1] border-transparent text-neutral-400'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 border"
                    style={{
                      backgroundColor: active ? style.fill : 'transparent',
                      borderColor: style.stroke,
                    }}
                  />
                  <span>{style.label}</span>
                </button>
              );
            })}
          </div>

          {quickEntities.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-neutral-400">Jump to:</span>
              {quickEntities.map((ent) => (
                <button
                  key={ent.id}
                  type="button"
                  onClick={() => {
                    setSelectedNodeId(ent.id);
                    setHopDepth(1);
                    resetViewport();
                  }}
                  className={`px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                    selectedNodeId === ent.id
                      ? 'bg-[#EEF2FF] border-[#2F55FA]/40 text-[#2F55FA] font-medium'
                      : 'bg-[#f8f6f5] border-black/10 text-neutral-700 hover:bg-white'
                  }`}
                >
                  {ent.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Split Canvas + Node Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Interactive SVG Canvas */}
        <div className="xl:col-span-8 bg-white rounded-2xl border border-black/10 relative overflow-hidden min-h-[540px] flex flex-col">
          {/* Canvas Top Overlay Toolbar */}
          <div className="px-4 py-2.5 border-b border-black/10 flex flex-wrap items-center justify-between gap-2 bg-[#FAFBFD] text-[11px]">
            <div className="flex items-center gap-2 text-neutral-600 tabular-nums">
              <span>
                Showing <strong className="text-black">{visibleNodes.length}</strong> nodes ·{' '}
                <strong className="text-black">{visibleEdges.length}</strong> links
              </span>
              {selectedNode && (
                <span className="text-[#2F55FA] font-medium">
                  · Focused: {selectedNode.label} ({hopDepth}-hop)
                </span>
              )}
            </div>

            <div className="flex items-center gap-1">
              {selectedNode && (
                <>
                  <button
                    type="button"
                    onClick={() => setHopDepth((d) => (d === 1 ? 2 : 1))}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-black/10 bg-white hover:bg-[#EEF2FF] text-neutral-700 hover:text-[#2F55FA] font-medium cursor-pointer"
                  >
                    <Expand className="w-3 h-3" />
                    <span>{hopDepth === 1 ? 'Expand 2-Hop' : '1-Hop View'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedNodeId(null);
                      setHopDepth(1);
                      resetViewport();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-black/10 bg-white hover:bg-[#f4f2f1] text-neutral-600 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Clear Focus</span>
                  </button>
                </>
              )}
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((z) => Number(Math.max(0.35, z - 0.15).toFixed(2)))}
                className="p-1.5 rounded-md border border-black/10 bg-white hover:bg-[#f4f2f1] text-neutral-700 cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-1.5 font-mono text-[10px] text-neutral-500 tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((z) => Number(Math.min(2.5, z + 0.15).toFixed(2)))}
                className="p-1.5 rounded-md border border-black/10 bg-white hover:bg-[#f4f2f1] text-neutral-700 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={resetViewport}
                className="px-2 py-1 rounded-md border border-black/10 bg-white hover:bg-[#f4f2f1] text-neutral-600 cursor-pointer"
              >
                Fit
              </button>
            </div>
          </div>

          <div className="relative flex-1 bg-[#FCFDFE]">
            {visibleNodes.length === 0 ? (
              <div className="h-[480px] flex flex-col items-center justify-center p-8 text-center text-xs text-neutral-500 space-y-2">
                <Network className="w-8 h-8 text-neutral-300" />
                <p className="font-medium text-neutral-700">No graph nodes match your current filter.</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setRepoFilter('all');
                    setCrossRepoOnly(false);
                    setEnabledTypes({
                      document: true,
                      repository: true,
                      entity: true,
                      topic: true,
                      person: true,
                      project: true,
                    });
                  }}
                  className="text-[#2F55FA] font-medium hover:underline cursor-pointer"
                >
                  Reset graph filters
                </button>
              </div>
            ) : (
              <svg
                viewBox="0 0 1100 680"
                className={`w-full h-[500px] select-none touch-none ${
                  isPanning ? 'cursor-grabbing' : 'cursor-grab'
                }`}
                onWheel={handleWheel}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
              >
                <defs>
                  <pattern id="atlas-graph-grid" width="28" height="28" patternUnits="userSpaceOnUse">
                    <circle cx="1.5" cy="1.5" r="1" fill="#E2E8F0" />
                  </pattern>
                </defs>
                <rect width="1100" height="680" fill="url(#atlas-graph-grid)" />

                <g
                  transform={`translate(${550 + pan.x}, ${340 + pan.y}) scale(${zoom}) translate(-550, -340)`}
                >
                  {/* Edges */}
                  {visibleEdges.map((edge) => {
                    const srcPos = layoutMap.get(edge.source);
                    const tgtPos = layoutMap.get(edge.target);
                    if (!srcPos || !tgtPos) return null;

                    const edgeStyle = getEdgeStyle(edge.type);
                    const isHighlighted =
                      !activeFocusId ||
                      edge.source === activeFocusId ||
                      edge.target === activeFocusId;
                    const opacity = activeFocusId ? (isHighlighted ? 0.92 : 0.14) : 0.55;

                    return (
                      <g key={edge.id} style={{ opacity }}>
                        <line
                          x1={srcPos.x}
                          y1={srcPos.y}
                          x2={tgtPos.x}
                          y2={tgtPos.y}
                          stroke={edgeStyle.stroke}
                          strokeWidth={isHighlighted && activeFocusId ? edgeStyle.width + 0.6 : edgeStyle.width}
                          strokeDasharray={edgeStyle.dash}
                        />
                        {activeFocusId && isHighlighted && (edge.crossRepository || edge.type === 'localized_from') && (
                          <text
                            x={(srcPos.x + tgtPos.x) / 2}
                            y={(srcPos.y + tgtPos.y) / 2 - 4}
                            textAnchor="middle"
                            fontSize="9"
                            fontWeight="600"
                            fill="#2F55FA"
                            className="pointer-events-none"
                          >
                            {edge.label.slice(0, 32)}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Nodes */}
                  {visibleNodes.map((node) => {
                    const pos = layoutMap.get(node.id);
                    if (!pos) return null;
                    const st = NODE_STYLE[node.type];
                    const isSelected = selectedNodeId === node.id;
                    const isMatched = matchedSearchIds.has(node.id);
                    const isDimmed = Boolean(activeFocusSet && !activeFocusSet.has(node.id));
                    const repoAccent = getRepoAccent(node.sourceApp);
                    const labelText =
                      node.label.length > 26 ? `${node.label.slice(0, 24)}…` : node.label;
                    const showLabel =
                      isSelected ||
                      hoveredNodeId === node.id ||
                      isMatched ||
                      node.type === 'repository' ||
                      node.type === 'entity' ||
                      node.type === 'project' ||
                      visibleNodes.length <= 45 ||
                      (activeFocusSet !== null && activeFocusSet.has(node.id));

                    return (
                      <g
                        key={node.id}
                        data-graph-node="true"
                        transform={`translate(${pos.x}, ${pos.y})`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedNodeId(node.id);
                          setHopDepth(1);
                        }}
                        onMouseEnter={() => setHoveredNodeId(node.id)}
                        onMouseLeave={() => setHoveredNodeId((cur) => (cur === node.id ? null : cur))}
                        style={{
                          opacity: isDimmed ? 0.2 : 1,
                          cursor: 'pointer',
                          transition: 'opacity 150ms ease',
                        }}
                      >
                        {(isSelected || isMatched) && (
                          <circle
                            r={st.radius + 7}
                            fill="none"
                            stroke="#2F55FA"
                            strokeWidth={2}
                            strokeOpacity={0.45}
                          />
                        )}

                        {node.type === 'document' ? (
                          <g>
                            <rect
                              x={-16}
                              y={-12}
                              width={32}
                              height={24}
                              rx={6}
                              fill="#FFFFFF"
                              stroke={isSelected ? '#2F55FA' : repoAccent}
                              strokeWidth={isSelected ? 2.4 : 1.75}
                            />
                            <rect
                              x={-16}
                              y={-12}
                              width={32}
                              height={5}
                              rx={2}
                              fill={repoAccent}
                            />
                            <text
                              y={7}
                              textAnchor="middle"
                              fontSize="8.5"
                              fontWeight="700"
                              fill="#334155"
                            >
                              {(node.fileName?.split('.').pop() || 'DOC').toUpperCase().slice(0, 4)}
                            </text>
                          </g>
                        ) : node.type === 'entity' ? (
                          <polygon
                            points="0,-16 16,0 0,16 -16,0"
                            fill={st.fill}
                            stroke={isSelected ? '#2F55FA' : st.stroke}
                            strokeWidth={isSelected ? 2.4 : 1.75}
                          />
                        ) : node.type === 'project' ? (
                          <polygon
                            points="-10,-15 10,-15 17,0 10,15 -10,15 -17,0"
                            fill={st.fill}
                            stroke={isSelected ? '#2F55FA' : st.stroke}
                            strokeWidth={isSelected ? 2.4 : 1.75}
                          />
                        ) : node.type === 'repository' ? (
                          <g>
                            <circle
                              r={st.radius}
                              fill="#0F172A"
                              stroke={repoAccent}
                              strokeWidth={2.5}
                            />
                            <text
                              y={3.5}
                              textAnchor="middle"
                              fontSize="9"
                              fontWeight="700"
                              fill="#FFFFFF"
                            >
                              {formatRepositoryLabel(node.sourceApp || node.label)
                                .slice(0, 4)
                                .toUpperCase()}
                            </text>
                          </g>
                        ) : (
                          <g>
                            <circle
                              r={st.radius}
                              fill={st.fill}
                              stroke={isSelected ? '#2F55FA' : st.stroke}
                              strokeWidth={isSelected ? 2.4 : 1.75}
                            />
                            {node.type === 'person' && (
                              <text
                                y={3.5}
                                textAnchor="middle"
                                fontSize="9"
                                fontWeight="700"
                                fill={st.badgeText}
                              >
                                {node.label
                                  .split(/\s+/)
                                  .map((p) => p[0])
                                  .join('')
                                  .slice(0, 2)
                                  .toUpperCase()}
                              </text>
                            )}
                          </g>
                        )}

                        {showLabel && (
                          <g transform={`translate(0, ${st.radius + 13})`}>
                            <rect
                              x={-(labelText.length * 3.1 + 6)}
                              y={-9}
                              width={labelText.length * 6.2 + 12}
                              height={14}
                              rx={4}
                              fill="rgba(255,255,255,0.92)"
                              stroke="rgba(15,23,42,0.08)"
                            />
                            <text
                              textAnchor="middle"
                              y={1}
                              fontSize="10"
                              fontWeight={isSelected || node.type === 'repository' ? '600' : '500'}
                              fill="#0F172A"
                            >
                              {labelText}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
                </g>
              </svg>
            )}

            {/* Legend Bar */}
            <div className="px-4 py-2 border-t border-black/10 bg-white flex flex-wrap items-center justify-between gap-3 text-[11px] text-neutral-500">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 border-t-2 border-dashed border-[#2F55FA]" />
                  <span>Cross-repository link</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 border-t-2 border-dashed border-emerald-600" />
                  <span>Master / Localization</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 bg-amber-600" />
                  <span>Shared Entity</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 bg-violet-500" />
                  <span>Person / Owner</span>
                </span>
              </div>
              <span>Drag background to pan · Scroll to zoom · Click any node to explore</span>
            </div>
          </div>
        </div>

        {/* Right Node Explorer Side Panel */}
        <aside className="xl:col-span-4 bg-white rounded-2xl border border-black/10 p-5 flex flex-col justify-between space-y-4">
          {!selectedNode || !selectedNeighborhood ? (
            <div className="space-y-4 my-auto py-8 text-center">
              <div className="w-11 h-11 rounded-2xl bg-[#EEF2FF] text-[#2F55FA] flex items-center justify-center mx-auto">
                <Layers className="w-5 h-5" />
              </div>
              <div className="space-y-1.5 max-w-xs mx-auto">
                <h3 className="text-sm font-semibold text-black">
                  Select a node to inspect connections
                </h3>
                <p className="text-xs text-neutral-500 leading-relaxed">
                  Click any document, entity, repository, person, topic, or project in the graph to explore cross-repository links and jump straight to the source record.
                </p>
              </div>
              <div className="pt-2 space-y-1.5 text-left">
                <p className="font-mono-identia text-[10px] uppercase tracking-wider text-neutral-400">
                  Most Connected Knowledge Hubs
                </p>
                <div className="divide-y divide-black/5 border border-black/10 rounded-xl overflow-hidden">
                  {activeGraph.nodes
                    .filter((n) => n.type !== 'repository')
                    .slice(0, 5)
                    .map((hub) => (
                      <button
                        key={hub.id}
                        type="button"
                        onClick={() => setSelectedNodeId(hub.id)}
                        className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-[#f8f6f5] text-left cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          {renderNodeIcon(hub.type, 'w-3.5 h-3.5 text-[#2F55FA] shrink-0')}
                          <span className="font-medium text-black truncate">{hub.label}</span>
                        </span>
                        <span className="text-[11px] text-neutral-500 tabular-nums shrink-0">
                          {hub.degree} links
                        </span>
                      </button>
                    ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4 overflow-y-auto max-h-[540px] pr-1">
              {/* Node Header */}
              <div className="space-y-1.5 pb-3 border-b border-black/10">
                <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500">
                  <span className="inline-flex items-center gap-1.5 font-mono-identia uppercase tracking-wider text-[#2F55FA]">
                    {renderNodeIcon(selectedNode.type, 'w-3.5 h-3.5')}
                    <span>{NODE_STYLE[selectedNode.type].label}</span>
                  </span>
                  <span className="tabular-nums">{selectedNode.degree} direct links</span>
                </div>

                <h3 className="text-base font-semibold text-black leading-snug break-words">
                  {selectedNode.label}
                </h3>

                {selectedNode.sublabel && (
                  <p className="text-xs text-neutral-500">{selectedNode.sublabel}</p>
                )}

                {selectedNode.type === 'document' && (
                  <p className="text-[11px] text-neutral-500 leading-relaxed">
                    {[
                      selectedNode.department,
                      selectedNode.serviceLine,
                      selectedNode.industry,
                      selectedNode.status,
                      selectedNode.ownerName ? `Owner: ${selectedNode.ownerName}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}

                {selectedNode.description && (
                  <p className="text-xs text-neutral-700 leading-relaxed pt-1">
                    {selectedNode.description}
                  </p>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap gap-2">
                {selectedNode.type === 'document' && typeof selectedNode.documentId === 'number' && (
                  <button
                    type="button"
                    onClick={() => onOpenDocument(selectedNode.documentId!, 'doc-preview')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#2F55FA] text-white text-xs font-medium hover:bg-[#2344D8] cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Open Source Document</span>
                  </button>
                )}

                {selectedNode.type === 'document' &&
                  selectedNode.sourceUrl &&
                  isLiveExternalSourceUrl(selectedNode.sourceUrl) && (
                    <a
                      href={selectedNode.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-black/15 text-xs font-medium text-neutral-700 hover:bg-[#f4f2f1]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>External Source</span>
                    </a>
                  )}

                {onAskAi && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskAi(
                        selectedNode.type === 'document'
                          ? `Summarize "${selectedNode.label}" and explain how it connects with related records across our repositories.`
                          : `What documents, decisions, and updates across our repositories relate to "${selectedNode.label}"?`,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#2F55FA]/35 bg-[#EEF2FF]/60 text-[#2F55FA] text-xs font-medium hover:bg-[#EEF2FF] cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Ask AI About This</span>
                  </button>
                )}
              </div>

              {/* Connected Documents (Cross-Repo & Direct) */}
              {selectedNeighborhood.neighborsByType.document.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-mono-identia text-[10px] uppercase tracking-wider text-neutral-500">
                    Connected Documents ({selectedNeighborhood.neighborsByType.document.length})
                  </p>
                  <div className="divide-y divide-black/5 border border-black/10 rounded-xl overflow-hidden">
                    {selectedNeighborhood.neighborsByType.document.slice(0, 12).map((docNode) => (
                      <div
                        key={docNode.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-[#f8f6f5]"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(docNode.id)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <p className="font-medium text-black truncate">{docNode.label}</p>
                          <p className="text-[11px] text-neutral-500 truncate">
                            {formatRepositoryLabel(docNode.sourceApp || 'knowledge_library')} ·{' '}
                            {docNode.country || 'Global'} · {docNode.status || 'published'}
                          </p>
                        </button>
                        {typeof docNode.documentId === 'number' && (
                          <button
                            type="button"
                            title="Open source document"
                            onClick={() => onOpenDocument(docNode.documentId!, 'doc-preview')}
                            className="p-1.5 rounded-lg text-[#2F55FA] hover:bg-[#EEF2FF] shrink-0 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Connected Entities, Projects, Topics, People & Repositories */}
              {(
                [
                  { type: 'entity', label: 'Entities & Standards' },
                  { type: 'project', label: 'Projects & Collections' },
                  { type: 'topic', label: 'Topics & Domains' },
                  { type: 'person', label: 'People & Owners' },
                  { type: 'repository', label: 'Repositories' },
                ] as const
              ).map(({ type, label }) => {
                const items = selectedNeighborhood.neighborsByType[type];
                if (!items || items.length === 0) return null;
                return (
                  <div key={type} className="space-y-1.5">
                    <p className="font-mono-identia text-[10px] uppercase tracking-wider text-neutral-500">
                      {label} ({items.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {items.slice(0, 12).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedNodeId(item.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-black/10 bg-[#FAFBFD] hover:bg-[#EEF2FF] hover:border-[#2F55FA]/40 text-xs text-neutral-800 hover:text-[#2F55FA] cursor-pointer"
                        >
                          {renderNodeIcon(item.type, 'w-3 h-3 shrink-0')}
                          <span className="truncate max-w-[180px]">{item.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
