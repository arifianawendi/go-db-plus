import React, { useState, useEffect } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as ConnectionHandler from '../../../wailsjs/go/handlers/ConnectionHandler';
import { Database, Shield, Terminal, X, CheckCircle, AlertCircle, Loader2 } from 'lucide-react';
import { Select } from '../common/Select';

interface Props {
  initialConfig?: domain.ConnectionConfig | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved: (conn: domain.ConnectionConfig, autoConnect: boolean) => void;
}

const COLOR_TAGS = [
  { id: 'green', label: 'Local', bg: 'bg-emerald-500' },
  { id: 'blue', label: 'Dev', bg: 'bg-blue-500' },
  { id: 'yellow', label: 'Staging', bg: 'bg-amber-500' },
  { id: 'red', label: 'Production', bg: 'bg-rose-500' },
  { id: 'purple', label: 'Custom', bg: 'bg-purple-500' },
];

export const ConnectionModal: React.FC<Props> = ({ initialConfig, isOpen, onClose, onSaved }) => {
  const [activeTab, setActiveTab] = useState<'general' | 'ssh'>('general');
  const [urlInput, setUrlInput] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<domain.TestConnectionResult | null>(null);
  const [isTestingSSH, setIsTestingSSH] = useState(false);
  const [sshTestResult, setSshTestResult] = useState<domain.TestConnectionResult | null>(null);

  const [form, setForm] = useState<domain.ConnectionConfig>(new domain.ConnectionConfig({
    id: '',
    name: 'New Connection',
    driver: 'postgres',
    host: '127.0.0.1',
    port: 5432,
    user: 'postgres',
    password: '',
    database: 'postgres',
    schema: 'public',
    sslMode: 'disable',
    colorTag: 'green',
    environment: 'local',
    ssh: new domain.SSHTunnelConfig({
      enabled: false,
      host: '',
      port: 22,
      user: '',
      authType: 'password',
      password: '',
      keyPath: '',
      passphrase: ''
    })
  }));

  useEffect(() => {
    if (initialConfig) {
      setForm(new domain.ConnectionConfig(initialConfig));
    } else {
      setForm(new domain.ConnectionConfig({
        id: '',
        name: 'New Connection',
        driver: 'postgres',
        host: '127.0.0.1',
        port: 5432,
        user: 'postgres',
        password: '',
        database: 'postgres',
        schema: 'public',
        sslMode: 'disable',
        colorTag: 'green',
        environment: 'local',
        ssh: new domain.SSHTunnelConfig({
          enabled: false,
          host: '',
          port: 22,
          user: '',
          authType: 'password',
          password: '',
          keyPath: '',
          passphrase: ''
        })
      }));
    }
    setTestResult(null);
  }, [initialConfig, isOpen]);

  if (!isOpen) return null;

  const handleDriverChange = (driver: string) => {
    const isPG = driver === 'postgres';
    setForm(prev => new domain.ConnectionConfig({
      ...prev,
      driver,
      port: isPG ? 5432 : 3306,
      user: isPG ? 'postgres' : 'root',
      database: isPG ? 'postgres' : '',
      schema: isPG ? 'public' : '',
    }));
  };

  const handleImportURL = () => {
    if (!urlInput.trim()) return;
    try {
      const raw = urlInput.trim();
      const protoMatch = raw.match(/^([a-zA-Z0-9+]+):\/\//);
      if (!protoMatch) {
        alert('Invalid connection string URL format');
        return;
      }
      const scheme = protoMatch[1].toLowerCase();
      const isPG = scheme.startsWith('postgres');
      const isMySQL = scheme.startsWith('mysql');

      if (!isPG && !isMySQL) {
        alert('Unsupported protocol. Please use postgres:// or mysql://');
        return;
      }

      const driver = isPG ? 'postgres' : 'mysql';
      let port = isPG ? 5432 : 3306;
      let user = isPG ? 'postgres' : 'root';
      let password = '';
      let host = '127.0.0.1';
      let database = '';

      const rest = raw.slice(protoMatch[0].length);
      const atIdx = rest.lastIndexOf('@');
      let hostPart = rest;

      if (atIdx !== -1) {
        const authPart = rest.slice(0, atIdx);
        hostPart = rest.slice(atIdx + 1);
        const colonIdx = authPart.indexOf(':');
        if (colonIdx !== -1) {
          user = decodeURIComponent(authPart.slice(0, colonIdx));
          password = decodeURIComponent(authPart.slice(colonIdx + 1));
        } else {
          user = decodeURIComponent(authPart);
        }
      }

      const slashIdx = hostPart.indexOf('/');
      let hostAndPort = hostPart;
      if (slashIdx !== -1) {
        hostAndPort = hostPart.slice(0, slashIdx);
        const pathAndQuery = hostPart.slice(slashIdx + 1);
        const qIdx = pathAndQuery.indexOf('?');
        database = qIdx !== -1 ? pathAndQuery.slice(0, qIdx) : pathAndQuery;
        const hashIdx = database.indexOf('#');
        if (hashIdx !== -1) database = database.slice(0, hashIdx);
      }

      const portColon = hostAndPort.lastIndexOf(':');
      if (portColon !== -1) {
        host = hostAndPort.slice(0, portColon) || '127.0.0.1';
        const parsedPort = parseInt(hostAndPort.slice(portColon + 1), 10);
        if (!isNaN(parsedPort) && parsedPort > 0) port = parsedPort;
      } else {
        host = hostAndPort || '127.0.0.1';
      }

      setForm(prev => new domain.ConnectionConfig({
        ...prev,
        driver,
        name: database || `${driver}-conn`,
        host,
        port,
        user,
        password,
        database,
        schema: isPG ? 'public' : '',
      }));
      setUrlInput('');
    } catch (e) {
      alert('Invalid connection string URL format');
    }
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await ConnectionHandler.TestConnection(form);
      setTestResult(res);
    } catch (err: any) {
      setTestResult(new domain.TestConnectionResult({
        success: false,
        message: err?.message || String(err)
      }));
    } finally {
      setIsTesting(false);
    }
  };

  const handleTestSSH = async () => {
    setIsTestingSSH(true);
    setSshTestResult(null);
    try {
      const res = await ConnectionHandler.TestSSH(form.ssh);
      setSshTestResult(res);
    } catch (err: any) {
      setSshTestResult(new domain.TestConnectionResult({
        success: false,
        message: err?.message || String(err),
      }));
    } finally {
      setIsTestingSSH(false);
    }
  };

  const handleSave = async (autoConnect: boolean = false) => {
    try {
      const savedId = await ConnectionHandler.SaveConnection(form);
      const updated = new domain.ConnectionConfig({ ...form, id: savedId });
      onSaved(updated, autoConnect);
      onClose();
    } catch (err: any) {
      alert('Failed to save connection: ' + (err?.message || String(err)));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-[#181b1f] border border-[#2c313a] rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#2c313a] bg-[#131518]">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                {form.id ? 'Edit Connection' : 'New Database Connection'}
              </h2>
              <p className="text-xs text-gray-400">Configure connection to MySQL or PostgreSQL</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#282c34] transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-[#2c313a] bg-[#16181c] px-6">
          <button
            onClick={() => setActiveTab('general')}
            className={`py-3 px-4 text-xs font-medium border-b-2 transition flex items-center space-x-2 ${
              activeTab === 'general'
                ? 'border-blue-500 text-blue-400'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            <Database className="w-4 h-4" />
            <span>General</span>
          </button>
          <button
            onClick={() => setActiveTab('ssh')}
            className={`py-3 px-4 text-xs font-medium border-b-2 transition flex items-center space-x-2 ${
              activeTab === 'ssh'
                ? 'border-blue-500 text-blue-400'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            <Terminal className="w-4 h-4" />
            <span>SSH Tunnel {form.ssh?.enabled && '•'}</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5 text-xs">

          {activeTab === 'general' ? (
            <>
              {/* URL Import Bar */}
              <div className="bg-[#1e2227] p-3 rounded-lg border border-[#2c313a] flex items-center space-x-2">
                <input
                  type="text"
                  placeholder="Paste URL (e.g. postgres://user:password@host:5432/db)"
                  value={urlInput}
                  onChange={e => setUrlInput(e.target.value)}
                  className="flex-1 bg-[#131518] border border-[#2c313a] rounded px-3 py-1.5 text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500 font-mono"
                />
                <button
                  type="button"
                  onClick={handleImportURL}
                  className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-800 border border-slate-300 dark:bg-[#2c313a] dark:hover:bg-[#3e4451] dark:text-gray-200 dark:border-transparent font-medium rounded transition text-xs shadow-sm"
                >
                  Import
                </button>
              </div>

              {/* Driver & Name */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-gray-400 font-medium mb-1">Database Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleDriverChange('postgres')}
                      className={`p-2.5 rounded-lg border text-left transition flex items-center space-x-2 ${
                        form.driver === 'postgres'
                          ? 'border-blue-500 bg-blue-500/10 text-white font-semibold'
                          : 'border-[#2c313a] bg-[#1e2227] text-gray-400 hover:text-white'
                      }`}
                    >
                      <span>PostgreSQL</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDriverChange('mysql')}
                      className={`p-2.5 rounded-lg border text-left transition flex items-center space-x-2 ${
                        form.driver === 'mysql'
                          ? 'border-blue-500 bg-blue-500/10 text-white font-semibold'
                          : 'border-[#2c313a] bg-[#1e2227] text-gray-400 hover:text-white'
                      }`}
                    >
                      <span>MySQL</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-gray-400 font-medium mb-1">Connection Name</label>
                    <input
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      autoComplete="off"
                      value={form.name}
                      onChange={e => setForm(prev => new domain.ConnectionConfig({ ...prev, name: e.target.value }))}
                      className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-gray-400 font-medium mb-1">Group (Optional)</label>
                    <input
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      autoComplete="off"
                      placeholder="e.g. Work, Staging, Personal"
                      value={form.group || ''}
                      onChange={e => setForm(prev => new domain.ConnectionConfig({ ...prev, group: e.target.value }))}
                      className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              </div>

              {/* Host & Port */}
              <div className="grid grid-cols-4 gap-4">
                <div className="col-span-3">
                  <label className="block text-gray-400 font-medium mb-1">Host / Server IP</label>
                  <input
                    type="text"
                    value={form.host}
                    onChange={e => setForm(prev => new domain.ConnectionConfig({ ...prev, host: e.target.value }))}
                    className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-gray-400 font-medium mb-1">Port</label>
                  <input
                    type="number"
                    value={form.port}
                    onChange={e => setForm(prev => new domain.ConnectionConfig({ ...prev, port: parseInt(e.target.value) || 0 }))}
                    className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* User & Password */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-gray-400 font-medium mb-1">Username</label>
                  <input
                    type="text"
                    value={form.user}
                    onChange={e => setForm(prev => new domain.ConnectionConfig({ ...prev, user: e.target.value }))}
                    className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-gray-400 font-medium mb-1">
                    Password <span className="text-gray-500 text-[10px]">(Secured in Keychain)</span>
                  </label>
                  <input
                    type="password"
                    placeholder="••••••••"
                    value={form.password || ''}
                    onChange={e => setForm(prev => new domain.ConnectionConfig({ ...prev, password: e.target.value }))}
                    className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Database & Schema */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-gray-400 font-medium mb-1">Database</label>
                  <input
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="off"
                    value={form.database}
                    onChange={e => setForm(prev => new domain.ConnectionConfig({ ...prev, database: e.target.value }))}
                    className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
                {form.driver === 'postgres' && (
                  <div>
                    <label className="block text-gray-400 font-medium mb-1">Schema</label>
                    <input
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      autoComplete="off"
                      placeholder="public"
                      value={form.schema || 'public'}
                      onChange={e => setForm(prev => new domain.ConnectionConfig({ ...prev, schema: e.target.value }))}
                      className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 font-mono focus:outline-none focus:border-blue-500"
                    />
                  </div>
                )}
              </div>

              {/* SSL & Color Tag */}
              <div className="grid grid-cols-2 gap-4 pt-2">
                <div>
                  <Select
                    label="SSL Mode"
                    value={form.sslMode}
                    onChange={e => setForm(prev => new domain.ConnectionConfig({ ...prev, sslMode: e.target.value }))}
                    options={[
                      { value: 'disable', label: 'Disable' },
                      { value: 'require', label: 'Require' },
                      { value: 'verify-ca', label: 'Verify CA' },
                      { value: 'verify-full', label: 'Verify Full' },
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-gray-400 font-medium mb-1">Environment Tag</label>
                  <div className="flex items-center space-x-2 pt-1">
                    {COLOR_TAGS.map(tag => (
                      <button
                        key={tag.id}
                        type="button"
                        title={tag.label}
                        onClick={() => setForm(prev => new domain.ConnectionConfig({
                          ...prev,
                          colorTag: tag.id,
                          environment: tag.label.toLowerCase()
                        }))}
                        className={`w-6 h-6 rounded-full ${tag.bg} transition ${
                          form.colorTag === tag.id ? 'ring-2 ring-white scale-110' : 'opacity-60 hover:opacity-100'
                        }`}
                      />
                    ))}
                    <span className="text-gray-400 text-xs pl-2 capitalize">{form.environment || 'Local'}</span>
                  </div>
                </div>
              </div>
            </>
          ) : (
            /* SSH Tunneling Tab */
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3 bg-[#1e2227] rounded-lg border border-[#2c313a]">
                <div>
                  <div className="font-semibold text-white">Enable SSH Tunnel</div>
                  <div className="text-gray-400 text-[11px]">Connect to database through a jump host / bastion</div>
                </div>
                <input
                  type="checkbox"
                  checked={form.ssh?.enabled || false}
                  onChange={e => setForm(prev => new domain.ConnectionConfig({
                    ...prev,
                    ssh: new domain.SSHTunnelConfig({ ...prev.ssh, enabled: e.target.checked })
                  }))}
                  className="w-4 h-4 rounded text-blue-500 bg-[#131518] border-[#2c313a] focus:ring-0 cursor-pointer"
                />
              </div>

              {form.ssh?.enabled && (
                <div className="space-y-4 pt-2">
                  <div className="grid grid-cols-4 gap-4">
                    <div className="col-span-3">
                      <label className="block text-gray-400 font-medium mb-1">SSH Host</label>
                      <input
                        type="text"
                        placeholder="bastion.example.com"
                        value={form.ssh.host}
                        onChange={e => setForm(prev => new domain.ConnectionConfig({
                          ...prev,
                          ssh: new domain.SSHTunnelConfig({ ...prev.ssh, host: e.target.value })
                        }))}
                        className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-gray-400 font-medium mb-1">Port</label>
                      <input
                        type="number"
                        value={form.ssh.port}
                        onChange={e => setForm(prev => new domain.ConnectionConfig({
                          ...prev,
                          ssh: new domain.SSHTunnelConfig({ ...prev.ssh, port: parseInt(e.target.value) || 22 })
                        }))}
                        className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-gray-400 font-medium mb-1">SSH Username</label>
                      <input
                        type="text"
                        placeholder="ubuntu"
                        value={form.ssh.user}
                        onChange={e => setForm(prev => new domain.ConnectionConfig({
                          ...prev,
                          ssh: new domain.SSHTunnelConfig({ ...prev.ssh, user: e.target.value })
                        }))}
                        className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <Select
                        label="Auth Type"
                        value={form.ssh.authType}
                        onChange={e => setForm(prev => new domain.ConnectionConfig({
                          ...prev,
                          ssh: new domain.SSHTunnelConfig({ ...prev.ssh, authType: e.target.value })
                        }))}
                        options={[
                          { value: 'password', label: 'Password' },
                          { value: 'key', label: 'Private Key (.pem / id_rsa)' },
                        ]}
                      />
                    </div>
                  </div>

                  {form.ssh.authType === 'password' ? (
                    <div>
                      <label className="block text-gray-400 font-medium mb-1">SSH Password</label>
                      <input
                        type="password"
                        placeholder="••••••••"
                        value={form.ssh.password || ''}
                        onChange={e => setForm(prev => new domain.ConnectionConfig({
                          ...prev,
                          ssh: new domain.SSHTunnelConfig({ ...prev.ssh, password: e.target.value })
                        }))}
                        className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 font-mono focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-gray-400 font-medium mb-1">Private Key Path</label>
                        <input
                          type="text"
                          placeholder="/Users/name/.ssh/id_rsa"
                          value={form.ssh.keyPath || ''}
                          onChange={e => setForm(prev => new domain.ConnectionConfig({
                            ...prev,
                            ssh: new domain.SSHTunnelConfig({ ...prev.ssh, keyPath: e.target.value })
                          }))}
                          className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 font-mono focus:outline-none focus:border-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-400 font-medium mb-1">Key Passphrase (Optional)</label>
                        <input
                          type="password"
                          placeholder="Passphrase"
                          value={form.ssh.passphrase || ''}
                          onChange={e => setForm(prev => new domain.ConnectionConfig({
                            ...prev,
                            ssh: new domain.SSHTunnelConfig({ ...prev.ssh, passphrase: e.target.value })
                          }))}
                          className="w-full bg-[#1e2227] border border-[#2c313a] rounded-lg px-3 py-2 text-gray-200 font-mono focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                  )}

                  {/* Test SSH Button */}
                  <div className="pt-3 border-t border-[#2c313a] flex items-center justify-between">
                    <button
                      type="button"
                      onClick={handleTestSSH}
                      disabled={isTestingSSH || !form.ssh.host}
                      className="px-3.5 py-1.5 bg-[#282c34] hover:bg-[#323842] border border-[#3e4451] rounded-lg text-xs font-medium text-gray-200 hover:text-white transition flex items-center space-x-1.5 disabled:opacity-50"
                    >
                      {isTestingSSH ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                      ) : (
                        <Terminal className="w-3.5 h-3.5 text-blue-400" />
                      )}
                      <span>Test SSH Connection</span>
                    </button>
                    <span className="text-[11px] text-gray-500">Test jump host authentication & latency</span>
                  </div>

                  {/* SSH Test Result */}
                  {sshTestResult && (
                    <div className={`p-3 rounded-lg border flex items-start space-x-2.5 ${
                      sshTestResult.success
                        ? 'bg-emerald-950/30 border-emerald-800 text-emerald-300'
                        : 'bg-rose-950/30 border-rose-800 text-rose-300'
                    }`}>
                      {sshTestResult.success ? (
                        <CheckCircle className="w-4 h-4 text-emerald-400 mt-0.5 flex-shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-rose-400 mt-0.5 flex-shrink-0" />
                      )}
                      <div className="flex-1 font-mono text-xs">
                        <div className="font-semibold">{sshTestResult.success ? 'SSH Tunnel OK' : 'SSH Error'}</div>
                        <div className="text-[11px] opacity-90 mt-0.5">{sshTestResult.message}</div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Test Connection Result Box */}
          {testResult && (
            <div className={`p-3 rounded-lg border flex items-start space-x-2.5 ${
              testResult.success
                ? 'bg-emerald-950/30 border-emerald-800 text-emerald-300'
                : 'bg-rose-950/30 border-rose-800 text-rose-300'
            }`}>
              {testResult.success ? (
                <CheckCircle className="w-4 h-4 text-emerald-400 mt-0.5 flex-shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-400 mt-0.5 flex-shrink-0" />
              )}
              <div className="flex-1">
                <div className="font-semibold text-xs">
                  {testResult.success ? 'Connection Successful!' : 'Connection Failed'}
                </div>
                <div className="text-[11px] opacity-90 mt-0.5 font-mono">
                  {testResult.message}
                  {testResult.success && testResult.latencyMs !== undefined && (
                    <span className="ml-2 font-semibold">• Latency: {testResult.latencyMs}ms</span>
                  )}
                  {testResult.serverVersion && (
                    <div className="text-[10px] opacity-75 mt-0.5">Version: {testResult.serverVersion}</div>
                  )}
                </div>
              </div>
            </div>
          )}

        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-[#2c313a] bg-[#131518]">
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={isTesting}
            className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 border border-slate-300 dark:bg-[#282c34] dark:hover:bg-[#323842] dark:text-gray-200 dark:border-[#3e4451] font-medium rounded-lg transition flex items-center space-x-2 text-xs shadow-sm"
          >
            {isTesting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Testing...</span>
              </>
            ) : (
              <span>Test Connection</span>
            )}
          </button>

          <div className="flex items-center space-x-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 hover:bg-slate-100 dark:hover:bg-[#282c34] text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white rounded-lg transition text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleSave(false)}
              className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 border border-slate-300 dark:bg-[#2c313a] dark:hover:bg-[#3e4451] dark:text-gray-200 dark:border-transparent font-medium rounded-lg transition text-xs shadow-sm"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => handleSave(true)}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 !text-white font-medium rounded-lg transition text-xs shadow-md shadow-blue-600/20"
            >
              Connect
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
