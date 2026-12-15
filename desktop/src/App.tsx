import React, { useEffect, useState } from 'react';
import {
  Code2,
  Compass,
  Settings,
  Sparkles,
  Video,
} from 'lucide-react';
import { DouyinItem, ProjectData, studioApi } from './api/client';
import { DiscoveryScreen } from './screens/DiscoveryScreen';
import { AiBuilderScreen } from './screens/AiBuilderScreen';
import { CodeStudioScreen } from './screens/CodeStudioScreen';
import { DouyinStudioScreen } from './screens/DouyinStudioScreen';
import { SettingsScreen } from './screens/SettingsScreen';

type NavTab = 'discovery' | 'ai' | 'code' | 'douyin' | 'settings';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('discovery');
  const [projects, setProjects] = useState<ProjectData[]>([]);
  const [currentProject, setCurrentProject] = useState<ProjectData | null>(null);
  const [capturedDouyin, setCapturedDouyin] = useState<DouyinItem | null>(null);
  const [pendingDouyinUrl, setPendingDouyinUrl] = useState<string | null>(null);
  const [backendOnline, setBackendOnline] = useState(false);

  useEffect(() => {
    studioApi
      .getHealth()
      .then(() => setBackendOnline(true))
      .catch(() => setBackendOnline(false));

    studioApi
      .listProjects()
      .then((list) => {
        setProjects(list);
        if (list.length > 0) setCurrentProject(list[0]);
      })
      .catch(() => {});
  }, []);

  const handleProjectCreated = (proj: ProjectData, target: 'ai' | 'code') => {
    setProjects((prev) => [proj, ...prev.filter((p) => p.project_id !== proj.project_id)]);
    setCurrentProject(proj);
    setActiveTab(target);
  };

  const handleProjectUpdated = (proj: ProjectData) => {
    setCurrentProject(proj);
    setProjects((prev) =>
      prev.map((p) => (p.project_id === proj.project_id ? proj : p))
    );
  };

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    { id: 'discovery', label: '1. Khám phá SP & Sàn', icon: <Compass className="w-4 h-4" /> },
    { id: 'ai', label: '2. AI Kịch bản & Voice', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'code', label: '3. Code Video (Remotion)', icon: <Code2 className="w-4 h-4" /> },
    { id: 'douyin', label: '4. Tải & Sửa Douyin', icon: <Video className="w-4 h-4" /> },
    { id: 'settings', label: 'Cài đặt', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      {/* Studio Top Navigation Bar */}
      <header className="h-14 shrink-0 bg-slate-900 border-b border-slate-800 px-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-400 to-rose-500 flex items-center justify-center text-slate-950 font-black text-sm">
            AV
          </div>
          <div>
            <h1 className="text-sm font-extrabold tracking-tight text-slate-100">
              Affiliate Video Studio
            </h1>
            <p className="text-[10px] text-slate-400">
              Electron • AI Script • Remotion Code • Douyin FFmpeg
            </p>
          </div>
        </div>

        <nav className="flex items-center gap-1.5">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
                  active
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 text-[11px]">
          <span
            className={`w-2 h-2 rounded-full ${
              backendOnline ? 'bg-emerald-400' : 'bg-rose-500'
            }`}
          />
          <span className="text-slate-400">
            {backendOnline ? 'Backend sẵn sàng' : 'Chưa bật Backend :8765'}
          </span>
        </div>
      </header>

      {/* Active Screen Workspace */}
      <main className="flex-1 min-h-0">
        {activeTab === 'discovery' && (
          <DiscoveryScreen
            onProjectCreated={handleProjectCreated}
            pendingDouyinUrl={pendingDouyinUrl}
            onClearPendingDouyinUrl={() => setPendingDouyinUrl(null)}
            onDouyinCaptured={(dy) => {
              setCapturedDouyin(dy);
              setActiveTab('douyin');
            }}
          />
        )}

        {activeTab === 'ai' && (
          <AiBuilderScreen
            project={currentProject}
            projects={projects}
            onSelectProject={setCurrentProject}
            onProjectUpdated={handleProjectUpdated}
            onOpenCodeStudio={() => setActiveTab('code')}
            onGoDiscovery={() => setActiveTab('discovery')}
          />
        )}

        {activeTab === 'code' && (
          <CodeStudioScreen
            project={currentProject}
            onProjectUpdated={handleProjectUpdated}
            onGoDiscovery={() => setActiveTab('discovery')}
          />
        )}

        {activeTab === 'douyin' && (
          <DouyinStudioScreen
            initialItem={capturedDouyin}
            onOpenInBrowser={(url) => {
              setPendingDouyinUrl(url);
              setActiveTab('discovery');
            }}
          />
        )}

        {activeTab === 'settings' && <SettingsScreen />}
      </main>
    </div>
  );
}
