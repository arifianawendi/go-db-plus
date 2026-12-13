import React, { useState } from 'react';
import { domain } from '../wailsjs/go/models';
import * as ConnectionHandler from '../wailsjs/go/handlers/ConnectionHandler';
import { ConnectionList } from './components/connection/ConnectionList';
import { Workspace } from './components/workspace/Workspace';
import { OpenConnectionItem } from './components/workspace/Sidebar';
import { SelectConnectionModal } from './components/workspace/SelectConnectionModal';
import { Loader2 } from 'lucide-react';

export const App: React.FC = () => {
  const [openConnections, setOpenConnections] = useState<OpenConnectionItem[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [isSelectModalOpen, setIsSelectModalOpen] = useState(false);

  const handleConnect = async (conn: domain.ConnectionConfig) => {
    // If already connected to this configuration/name AND the exact same database, switch to it
    const existing = openConnections.find(
      c =>
        ((conn.id && c.config.id === conn.id) || c.session.connectionName === conn.name) &&
        (c.session.database === conn.database || (!c.session.database && !conn.database))
    );
    if (existing) {
      setActiveSessionId(existing.session.sessionId);
      return;
    }

    setIsConnecting(true);
    setConnectError(null);
    try {
      const session = await ConnectionHandler.Connect(conn);
      const newItem: OpenConnectionItem = { session, config: conn };
      setOpenConnections(prev => [...prev, newItem]);
      setActiveSessionId(session.sessionId);
    } catch (err: any) {
      setConnectError(err?.message || String(err));
    } finally {
      setIsConnecting(false);
    }
  };

  const handleOpenDatabaseInNewTab = async (sessionId: string, newDb: string) => {
    const source = openConnections.find(c => c.session.sessionId === sessionId);
    if (!source) return;

    // If already open in another tab, just switch to it
    const existing = openConnections.find(
      c =>
        ((source.config.id && c.config.id === source.config.id) ||
          c.session.connectionName === source.session.connectionName) &&
        c.session.database === newDb
    );
    if (existing) {
      setActiveSessionId(existing.session.sessionId);
      return;
    }

    setIsConnecting(true);
    setConnectError(null);
    try {
      const newSession = await ConnectionHandler.OpenDatabaseSession(sessionId, newDb);
      const newItem: OpenConnectionItem = {
        session: newSession,
        config: domain.ConnectionConfig.createFrom({ ...source.config, database: newDb }),
      };
      setOpenConnections(prev => [...prev, newItem]);
      setActiveSessionId(newSession.sessionId);
    } catch (err: any) {
      setConnectError(err?.message || String(err));
    } finally {
      setIsConnecting(false);
    }
  };

  const handleUpdateSessionDatabase = (sessionId: string, newDb: string) => {
    setOpenConnections(prev =>
      prev.map(c =>
        c.session.sessionId === sessionId
          ? {
              ...c,
              session: domain.SessionInfo.createFrom({ ...c.session, database: newDb }),
              config: domain.ConnectionConfig.createFrom({ ...c.config, database: newDb }),
            }
          : c
      )
    );
  };

  const handleCloseSession = async (sessionId: string) => {
    try {
      await ConnectionHandler.Disconnect(sessionId);
    } catch (err) {
      console.error('Disconnect error:', err);
    }

    setOpenConnections(prev => {
      const next = prev.filter(c => c.session.sessionId !== sessionId);
      if (activeSessionId === sessionId) {
        if (next.length > 0) {
          setActiveSessionId(next[0].session.sessionId);
        } else {
          setActiveSessionId(null);
        }
      }
      return next;
    });
  };

  return (
    <div className="w-screen h-screen overflow-hidden bg-[#131518] text-[#abb2bf]">
      {/* Loading overlay during connection */}
      {isConnecting && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="p-6 bg-[#181b1f] border border-[#2c313a] rounded-2xl shadow-2xl flex flex-col items-center space-y-3">
            <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
            <div className="text-sm font-semibold text-white">Connecting to Database...</div>
            <div className="text-xs text-gray-400 font-mono">Establishing secure session & pool</div>
          </div>
        </div>
      )}

      {/* Connection error toast */}
      {connectError && (
        <div className="fixed bottom-6 right-6 z-50 p-4 max-w-md bg-rose-950/90 border border-rose-800 rounded-xl shadow-2xl text-rose-200 text-xs font-mono flex items-start justify-between space-x-3">
          <div className="flex-1 whitespace-pre-wrap">{connectError}</div>
          <button onClick={() => setConnectError(null)} className="text-rose-400 hover:text-white font-bold">✕</button>
        </div>
      )}

      {/* Main views */}
      {openConnections.length > 0 ? (
        <>
          {openConnections.map(item => (
            <div
              key={item.session.sessionId}
              className={`w-full h-full ${item.session.sessionId === activeSessionId ? 'block' : 'hidden'}`}
            >
              <Workspace
                session={item.session}
                colorTag={item.config.colorTag}
                environment={item.config.environment}
                openConnections={openConnections}
                activeSessionId={activeSessionId || undefined}
                onSelectSession={setActiveSessionId}
                onCloseSession={handleCloseSession}
                onAddNewConnection={() => setIsSelectModalOpen(true)}
                onDisconnect={() => handleCloseSession(item.session.sessionId)}
                onOpenDatabaseInNewTab={handleOpenDatabaseInNewTab}
                onUpdateSessionDatabase={handleUpdateSessionDatabase}
              />
            </div>
          ))}

          {isSelectModalOpen && (
            <SelectConnectionModal
              isOpen={isSelectModalOpen}
              onClose={() => setIsSelectModalOpen(false)}
              onConnect={handleConnect}
              openSessionIds={openConnections.map(c => c.session.sessionId)}
              openConnNames={openConnections.map(c => c.session.connectionName)}
            />
          )}
        </>
      ) : (
        <ConnectionList onConnect={handleConnect} />
      )}
    </div>
  );
};

export default App;

