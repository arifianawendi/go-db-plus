import React, { useState, useEffect } from 'react';
import { domain } from '../../../wailsjs/go/models';
import * as QueryHandler from '../../../wailsjs/go/handlers/QueryHandler';
import {
  Users,
  UserPlus,
  Trash2,
  Key,
  Shield,
  ShieldCheck,
  Search,
  Check,
  AlertCircle,
  X,
  Play,
  RotateCcw,
  Code2,
  Lock,
  Globe
} from 'lucide-react';

interface DbUser {
  username: string;
  host?: string;
  isSuper?: boolean;
  canLogin?: boolean;
}

interface PgDbPrivilege {
  databaseName: string;
  isOwner: boolean;
  canConnect: boolean;
  canCreate: boolean;
  canTemp: boolean;
}

interface PgTablePrivilege {
  schema: string;
  tableName: string;
  privileges: string[];
}

interface PgRoleMeta {
  isSuper: boolean;
  canCreateDb: boolean;
  canCreateRole: boolean;
  canLogin: boolean;
  bypassRls: boolean;
  memberOf: string[];
}

interface MysqlGrantEntry {
  scope: string;
  privileges: string[];
  withGrantOption: boolean;
  raw: string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  session: domain.SessionInfo;
  currentDatabase: string;
  currentSchema: string;
}

const COMMON_PRIVILEGES = [
  { key: 'SELECT', label: 'SELECT (Read rows)', category: 'Data' },
  { key: 'INSERT', label: 'INSERT (Add rows)', category: 'Data' },
  { key: 'UPDATE', label: 'UPDATE (Modify rows)', category: 'Data' },
  { key: 'DELETE', label: 'DELETE (Remove rows)', category: 'Data' },
  { key: 'CREATE', label: 'CREATE (New tables & schemas)', category: 'Structure' },
  { key: 'ALTER', label: 'ALTER (Modify table columns & keys)', category: 'Structure' },
  { key: 'DROP', label: 'DROP (Delete tables & schemas)', category: 'Structure' },
  { key: 'INDEX', label: 'INDEX (Create/drop indexes)', category: 'Structure' },
  { key: 'EXECUTE', label: 'EXECUTE (Run routines & functions)', category: 'Advanced' },
  { key: 'REFERENCES', label: 'REFERENCES (Foreign keys)', category: 'Advanced' },
];

export const UserManagerModal: React.FC<Props> = ({
  isOpen,
  onClose,
  session,
  currentDatabase,
  currentSchema,
}) => {
  const isPG = session.driver === 'postgres';

  const [users, setUsers] = useState<DbUser[]>([]);
  const [search, setSearch] = useState('');
  const [selectedUser, setSelectedUser] = useState<DbUser | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);

  // Form states
  const [formUsername, setFormUsername] = useState('');
  const [formHost, setFormHost] = useState('%');
  const [formPassword, setFormPassword] = useState('');
  const [isSuperuser, setIsSuperuser] = useState(false);
  const [canCreateDB, setCanCreateDB] = useState(false);
  const [selectedPrivileges, setSelectedPrivileges] = useState<Set<string>>(
    new Set(['SELECT', 'INSERT', 'UPDATE', 'DELETE'])
  );
  const [scope, setScope] = useState<'global' | 'database'>('database');
  const [showSqlPreview, setShowSqlPreview] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Current user privileges inspection state
  const [isLoadingPrivs, setIsLoadingPrivs] = useState(false);
  const [privError, setPrivError] = useState<string | null>(null);
  const [pgRoleMeta, setPgRoleMeta] = useState<PgRoleMeta | null>(null);
  const [pgDbPrivs, setPgDbPrivs] = useState<PgDbPrivilege[]>([]);
  const [pgTablePrivs, setPgTablePrivs] = useState<PgTablePrivilege[]>([]);
  const [mysqlGrants, setMysqlGrants] = useState<MysqlGrantEntry[]>([]);
  const [showRawGrants, setShowRawGrants] = useState(false);

  // Fetch users on open
  const loadUsers = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      if (isPG) {
        const query = `SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolcanlogin FROM pg_roles WHERE rolcanlogin = true ORDER BY rolname ASC;`;
        const res = await QueryHandler.ExecuteQuery(session.sessionId, query);
        if (res && res[0] && res[0].rows) {
          const loaded: DbUser[] = res[0].rows.map(r => ({
            username: String(r['rolname'] || ''),
            isSuper: Boolean(r['rolsuper']),
            canLogin: Boolean(r['rolcanlogin']),
          }));
          setUsers(loaded);
          if (loaded.length > 0 && !selectedUser) {
            handleSelectUser(loaded[0]);
          }
        }
      } else {
        // MySQL
        const query = `SELECT User, Host FROM mysql.user ORDER BY User ASC;`;
        const res = await QueryHandler.ExecuteQuery(session.sessionId, query);
        if (res && res[0] && res[0].rows) {
          const loaded: DbUser[] = res[0].rows.map(r => ({
            username: String(r['User'] || ''),
            host: String(r['Host'] || '%'),
          }));
          setUsers(loaded);
          if (loaded.length > 0 && !selectedUser) {
            handleSelectUser(loaded[0]);
          }
        }
      }
    } catch (err: any) {
      console.error('Failed to load users:', err);
      setErrorMsg(`Could not fetch users: ${err?.message || String(err)}`);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadUsers();
    }
  }, [isOpen, session.sessionId, isPG]);

  if (!isOpen) return null;

  const loadUserPrivileges = async (u: DbUser) => {
    setIsLoadingPrivs(true);
    setPrivError(null);
    const activeDB = currentDatabase || session.database;
    const activeSchema = currentSchema || 'public';

    try {
      if (isPG) {
        const escUser = u.username.replace(/'/g, "''");
        const roleQuery = `
          SELECT r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolcanlogin, r.rolbypassrls,
                 COALESCE(ARRAY_TO_STRING(ARRAY(
                   SELECT m.rolname FROM pg_auth_members am
                   JOIN pg_roles m ON m.oid = am.roleid
                   WHERE am.member = r.oid
                   ORDER BY m.rolname
                 ), ','), '') AS member_of
          FROM pg_roles r WHERE r.rolname = '${escUser}';
        `;
        const dbPrivQuery = `
          SELECT d.datname AS database_name,
                 pg_get_userbyid(d.datdba) = '${escUser}' AS is_owner,
                 has_database_privilege('${escUser}', d.datname, 'CONNECT') AS can_connect,
                 has_database_privilege('${escUser}', d.datname, 'CREATE') AS can_create,
                 has_database_privilege('${escUser}', d.datname, 'TEMP') AS can_temp
          FROM pg_database d
          WHERE d.datistemplate = false
          ORDER BY d.datname ASC;
        `;
        const tblPrivQuery = `
          SELECT table_schema, table_name, STRING_AGG(privilege_type, ', ' ORDER BY privilege_type) AS privileges
          FROM information_schema.table_privileges
          WHERE grantee = '${escUser}'
            AND table_schema NOT IN ('pg_catalog', 'information_schema')
          GROUP BY table_schema, table_name
          ORDER BY table_schema, table_name
          LIMIT 200;
        `;

        const [roleRes, dbRes, tblRes] = await Promise.all([
          QueryHandler.ExecuteQuery(session.sessionId, roleQuery),
          QueryHandler.ExecuteQuery(session.sessionId, dbPrivQuery),
          QueryHandler.ExecuteQuery(session.sessionId, tblPrivQuery),
        ]);

        if (roleRes?.[0]?.rows?.[0]) {
          const r = roleRes[0].rows[0];
          const memberStr = String(r['member_of'] || '').trim();
          const meta: PgRoleMeta = {
            isSuper: Boolean(r['rolsuper']),
            canCreateDb: Boolean(r['rolcreatedb']),
            canCreateRole: Boolean(r['rolcreaterole']),
            canLogin: Boolean(r['rolcanlogin']),
            bypassRls: Boolean(r['rolbypassrls']),
            memberOf: memberStr ? memberStr.split(',').filter(Boolean) : [],
          };
          setPgRoleMeta(meta);
          setIsSuperuser(meta.isSuper);
          setCanCreateDB(meta.canCreateDb);
        } else {
          setPgRoleMeta(null);
        }

        if (dbRes?.[0]?.rows) {
          setPgDbPrivs(
            dbRes[0].rows.map(r => ({
              databaseName: String(r['database_name'] || ''),
              isOwner: Boolean(r['is_owner']),
              canConnect: Boolean(r['can_connect']),
              canCreate: Boolean(r['can_create']),
              canTemp: Boolean(r['can_temp']),
            }))
          );
        } else {
          setPgDbPrivs([]);
        }

        if (tblRes?.[0]?.rows) {
          const parsedTbls: PgTablePrivilege[] = tblRes[0].rows.map(r => ({
            schema: String(r['table_schema'] || ''),
            tableName: String(r['table_name'] || ''),
            privileges: String(r['privileges'] || '')
              .split(',')
              .map(s => s.trim().toUpperCase())
              .filter(Boolean),
          }));
          setPgTablePrivs(parsedTbls);

          const schemaPrivSet = new Set<string>();
          parsedTbls
            .filter(t => t.schema === activeSchema)
            .forEach(t => t.privileges.forEach(p => schemaPrivSet.add(p)));
          if (schemaPrivSet.size > 0) {
            setSelectedPrivileges(
              new Set(Array.from(schemaPrivSet).filter(p => COMMON_PRIVILEGES.some(cp => cp.key === p)))
            );
          }
        } else {
          setPgTablePrivs([]);
        }
      } else {
        const escUser = u.username.replace(/'/g, "\\'");
        const escHost = (u.host || '%').replace(/'/g, "\\'");
        const res = await QueryHandler.ExecuteQuery(
          session.sessionId,
          `SHOW GRANTS FOR '${escUser}'@'${escHost}';`
        );
        if (res?.[0]?.error) {
          throw new Error(res[0].error);
        }
        const entries: MysqlGrantEntry[] = [];
        let hasGlobalAll = false;
        const activeDbPrivs = new Set<string>();

        if (res?.[0]?.rows) {
          res[0].rows.forEach(row => {
            const raw = String(Object.values(row)[0] || '').trim();
            if (!raw) return;
            const match = raw.match(/^GRANT\s+(.+?)\s+ON\s+(.+?)\s+TO\s+/i);
            const privStr = match ? match[1] : raw;
            const scopeStr = match ? match[2] : '*.*';
            const withGrantOption = /\bWITH\s+GRANT\s+OPTION\b/i.test(raw);
            const privileges = privStr
              .split(',')
              .map(p => p.trim().toUpperCase())
              .filter(Boolean);

            entries.push({ scope: scopeStr, privileges, withGrantOption, raw });

            const normalizedScope = scopeStr.replace(/`/g, '');
            if (normalizedScope === '*.*' && privileges.includes('ALL PRIVILEGES')) {
              hasGlobalAll = true;
            }
            if (normalizedScope === '*.*' || normalizedScope === `${activeDB}.*`) {
              if (privileges.includes('ALL PRIVILEGES')) {
                COMMON_PRIVILEGES.forEach(cp => activeDbPrivs.add(cp.key));
              } else {
                privileges.forEach(p => {
                  if (COMMON_PRIVILEGES.some(cp => cp.key === p)) activeDbPrivs.add(p);
                });
              }
            }
          });
        }

        setMysqlGrants(entries);
        setIsSuperuser(hasGlobalAll);
        if (activeDbPrivs.size > 0) {
          setSelectedPrivileges(activeDbPrivs);
        }
      }
    } catch (err: any) {
      setPrivError(err?.message || String(err));
      setPgRoleMeta(null);
      setPgDbPrivs([]);
      setPgTablePrivs([]);
      setMysqlGrants([]);
    } finally {
      setIsLoadingPrivs(false);
    }
  };

  const handleSelectUser = (u: DbUser) => {
    setSelectedUser(u);
    setIsCreatingNew(false);
    setFormUsername(u.username);
    setFormHost(u.host || '%');
    setFormPassword('');
    setIsSuperuser(!!u.isSuper);
    setCanCreateDB(false);
    setErrorMsg(null);
    setSuccessMsg(null);
    loadUserPrivileges(u);
  };

  const handleStartCreateNew = () => {
    setIsCreatingNew(true);
    setSelectedUser(null);
    setFormUsername('');
    setFormHost('%');
    setFormPassword('');
    setIsSuperuser(false);
    setSelectedPrivileges(new Set(['SELECT', 'INSERT', 'UPDATE', 'DELETE']));
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const togglePrivilege = (priv: string) => {
    setSelectedPrivileges(prev => {
      const next = new Set(prev);
      if (next.has(priv)) {
        next.delete(priv);
      } else {
        next.add(priv);
      }
      return next;
    });
  };

  const applyPreset = (preset: 'read_only' | 'read_write' | 'all') => {
    if (preset === 'read_only') {
      setSelectedPrivileges(new Set(['SELECT']));
    } else if (preset === 'read_write') {
      setSelectedPrivileges(new Set(['SELECT', 'INSERT', 'UPDATE', 'DELETE']));
    } else {
      setSelectedPrivileges(new Set(COMMON_PRIVILEGES.map(p => p.key)));
    }
  };

  // Generate User Management SQL
  const generateSQL = (): string => {
    const targetUser = formUsername.trim();
    if (!targetUser) return '-- Enter a valid username';

    const privList = Array.from(selectedPrivileges).join(', ');
    const activeDB = currentDatabase || session.database;
    const activeSchema = currentSchema || 'public';

    if (isPG) {
      const qUser = `"${targetUser}"`;
      if (isCreatingNew) {
        let sql = `CREATE ROLE ${qUser} WITH LOGIN`;
        if (formPassword) {
          sql += ` PASSWORD '${formPassword.replace(/'/g, "''")}'`;
        }
        if (isSuperuser) {
          sql += ` SUPERUSER`;
        }
        if (canCreateDB) {
          sql += ` CREATEDB`;
        }
        sql += `;\n`;

        if (!isSuperuser && privList) {
          if (scope === 'database') {
            sql += `GRANT USAGE ON SCHEMA "${activeSchema}" TO ${qUser};\n`;
            sql += `GRANT ${privList} ON ALL TABLES IN SCHEMA "${activeSchema}" TO ${qUser};`;
          } else {
            sql += `GRANT ALL PRIVILEGES ON DATABASE "${activeDB}" TO ${qUser};`;
          }
        }
        return sql;
      } else {
        // Alter existing PG user
        let sql = '';
        if (formPassword) {
          sql += `ALTER ROLE ${qUser} WITH PASSWORD '${formPassword.replace(/'/g, "''")}';\n`;
        }
        if (isSuperuser) {
          sql += `ALTER ROLE ${qUser} WITH SUPERUSER;\n`;
        }
        if (privList) {
          if (scope === 'database') {
            sql += `GRANT USAGE ON SCHEMA "${activeSchema}" TO ${qUser};\n`;
            sql += `GRANT ${privList} ON ALL TABLES IN SCHEMA "${activeSchema}" TO ${qUser};`;
          } else {
            sql += `GRANT ALL PRIVILEGES ON DATABASE "${activeDB}" TO ${qUser};`;
          }
        }
        return sql || '-- No modifications specified.';
      }
    } else {
      // MySQL
      const userHost = `'${targetUser}'@'${formHost}'`;
      if (isCreatingNew) {
        let sql = `CREATE USER ${userHost} IDENTIFIED BY '${formPassword.replace(/'/g, "\\'")}';\n`;
        const grantTarget = scope === 'global' ? `*.*` : `\`${activeDB}\`.*`;
        if (isSuperuser) {
          sql += `GRANT ALL PRIVILEGES ON *.* TO ${userHost} WITH GRANT OPTION;\n`;
        } else if (privList) {
          sql += `GRANT ${privList} ON ${grantTarget} TO ${userHost};\n`;
        }
        sql += `FLUSH PRIVILEGES;`;
        return sql;
      } else {
        // Alter existing MySQL user
        let sql = '';
        if (formPassword) {
          sql += `ALTER USER ${userHost} IDENTIFIED BY '${formPassword.replace(/'/g, "\\'")}';\n`;
        }
        const grantTarget = scope === 'global' ? `*.*` : `\`${activeDB}\`.*`;
        if (isSuperuser) {
          sql += `GRANT ALL PRIVILEGES ON *.* TO ${userHost} WITH GRANT OPTION;\n`;
        } else if (privList) {
          sql += `GRANT ${privList} ON ${grantTarget} TO ${userHost};\n`;
        }
        sql += `FLUSH PRIVILEGES;`;
        return sql;
      }
    }
  };

  // Execute Changes
  const handleApply = async () => {
    const sql = generateSQL().trim();
    if (!sql || sql.startsWith('--')) {
      setErrorMsg('No SQL statements to execute.');
      return;
    }

    setIsExecuting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const results = await QueryHandler.ExecuteQuery(session.sessionId, sql);
      for (const res of results) {
        if (res.error) throw new Error(res.error);
      }
      setSuccessMsg(isCreatingNew ? 'User created successfully!' : 'User updated successfully!');
      await loadUsers();
      if (!isCreatingNew && selectedUser) {
        await loadUserPrivileges(selectedUser);
      }
      setIsCreatingNew(false);
      setFormPassword('');
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setIsExecuting(false);
    }
  };

  // Drop User
  const handleDropUser = async () => {
    if (!selectedUser) return;
    if (!confirm(`Are you sure you want to drop user "${selectedUser.username}"? This cannot be undone.`)) {
      return;
    }

    setIsExecuting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      let dropSql = '';
      if (isPG) {
        dropSql = `DROP ROLE IF EXISTS "${selectedUser.username}";`;
      } else {
        dropSql = `DROP USER IF EXISTS '${selectedUser.username}'@'${selectedUser.host || '%'}'; FLUSH PRIVILEGES;`;
      }

      const results = await QueryHandler.ExecuteQuery(session.sessionId, dropSql);
      for (const res of results) {
        if (res.error) throw new Error(res.error);
      }
      setSuccessMsg(`User ${selectedUser.username} dropped successfully.`);
      setSelectedUser(null);
      await loadUsers();
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setIsExecuting(false);
    }
  };

  const filteredUsers = users.filter(u =>
    u.username.toLowerCase().includes(search.toLowerCase()) ||
    (u.host && u.host.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div 
        className="w-full max-w-5xl h-[86vh] bg-[#181b1f] border border-[#2c313a] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-gray-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="px-5 py-3.5 border-b border-[#2c313a] bg-[#141619] flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-xl bg-purple-600/20 text-purple-400 border border-purple-500/30 flex items-center justify-center shadow-sm">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-white flex items-center space-x-2">
                <span>Database Users & Privileges</span>
                <span className={`text-[10px] uppercase font-mono px-1.5 py-0.5 rounded border font-semibold ${
                  session.driver === 'postgres'
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-300'
                    : 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300'
                }`}>
                  {session.driver}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-gray-400 font-mono">
                Scope: <span className="text-slate-900 dark:text-gray-200 font-semibold">{currentDatabase || session.database}</span>
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#282c34] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Main Body: Left (User list) + Right (Privilege Editor) */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left Column: Users List */}
          <div className="w-64 border-r border-[#2c313a] bg-[#16181c] flex flex-col h-full">
            <div className="p-3 border-b border-[#2c313a]/60 flex items-center justify-between space-x-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-gray-500" />
                <input
                  type="text"
                  placeholder="Filter users..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className="w-full bg-[#121417] border border-[#2c313a] rounded-lg pl-7 pr-2.5 py-1 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <button
                onClick={handleStartCreateNew}
                className="p-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition shadow-sm"
                title="Add New User"
              >
                <UserPlus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {isLoading ? (
                <div className="text-center py-8 text-xs text-gray-500">Loading users...</div>
              ) : filteredUsers.length === 0 ? (
                <div className="text-center py-8 text-xs text-gray-500">No users found</div>
              ) : (
                filteredUsers.map(u => {
                  const isSelected = selectedUser?.username === u.username && (!u.host || selectedUser?.host === u.host);
                  return (
                    <div
                      key={`${u.username}_${u.host || ''}`}
                      onClick={() => handleSelectUser(u)}
                      className={`px-3 py-2 rounded-lg cursor-pointer transition flex items-center justify-between text-xs ${
                        isSelected
                          ? 'bg-blue-600/20 border border-blue-500/40 text-white font-medium'
                          : 'hover:bg-[#20242b] text-gray-300'
                      }`}
                    >
                      <div className="flex items-center space-x-2 truncate">
                        <Users className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                        <span className="truncate">{u.username}</span>
                      </div>
                      {u.host && (
                        <span className="text-[10px] text-gray-500 font-mono truncate max-w-[70px]">
                          @{u.host}
                        </span>
                      )}
                      {u.isSuper && (
                        <span className="text-[9px] px-1 py-0.2 rounded bg-amber-500/20 text-amber-400 font-mono">
                          SUPER
                        </span>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column: User Details & Privileges */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-[#131518]">
            {/* Header info */}
            <div className="flex items-center justify-between pb-3 border-b border-[#2c313a]">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                  <span>{isCreatingNew ? 'Create New Database User' : `User: ${formUsername}`}</span>
                  {!isCreatingNew && selectedUser?.host && (
                    <span className="text-xs text-gray-400 font-mono">@{selectedUser.host}</span>
                  )}
                </h3>
                <p className="text-xs text-gray-400 font-mono mt-0.5">
                  Configure authentication credentials, scopes, and database access privileges
                </p>
              </div>

              {!isCreatingNew && selectedUser && (
                <button
                  onClick={handleDropUser}
                  disabled={isExecuting}
                  className="px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-700 hover:bg-rose-600 hover:text-white dark:bg-rose-950/40 dark:border-rose-800/60 dark:text-rose-300 dark:hover:bg-rose-900/60 text-xs font-semibold flex items-center space-x-1.5 transition shadow-sm"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                  <span>Drop User</span>
                </button>
              )}
            </div>

            {/* Account Credentials */}
            <div className="p-4 rounded-xl bg-[#181b1f] border border-[#2c313a] space-y-3">
              <span className="text-xs font-bold text-gray-300 flex items-center space-x-2">
                <Lock className="w-3.5 h-3.5 text-blue-400" />
                <span>Account Credentials</span>
              </span>

              <div className="grid grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block text-gray-400 mb-1">Username</label>
                  <input
                    type="text"
                    disabled={!isCreatingNew}
                    value={formUsername}
                    onChange={e => setFormUsername(e.target.value)}
                    placeholder="db_username"
                    className="w-full bg-[#121417] border border-[#2c313a] rounded-lg px-3 py-1.5 text-white font-mono focus:border-blue-500 focus:outline-none disabled:opacity-50"
                  />
                </div>

                {!isPG && (
                  <div>
                    <label className="block text-gray-400 mb-1">Host Pattern</label>
                    <input
                      type="text"
                      disabled={!isCreatingNew}
                      value={formHost}
                      onChange={e => setFormHost(e.target.value)}
                      placeholder="% (Any) or localhost"
                      className="w-full bg-[#121417] border border-[#2c313a] rounded-lg px-3 py-1.5 text-white font-mono focus:border-blue-500 focus:outline-none disabled:opacity-50"
                    />
                  </div>
                )}

                <div className={isPG ? 'col-span-2' : ''}>
                  <label className="block text-gray-400 mb-1">
                    {isCreatingNew ? 'Password' : 'Change Password (leave blank to keep current)'}
                  </label>
                  <input
                    type="password"
                    value={formPassword}
                    onChange={e => setFormPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-[#121417] border border-[#2c313a] rounded-lg px-3 py-1.5 text-white font-mono focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Scope & Presets */}
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#181b1f] border border-[#2c313a] text-xs">
              <div className="flex items-center space-x-3">
                <Globe className="w-4 h-4 text-emerald-400" />
                <span className="text-gray-300 font-semibold">Grant Scope:</span>
                <label className="flex items-center space-x-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="grantScope"
                    checked={scope === 'database'}
                    onChange={() => setScope('database')}
                    className="text-blue-600 focus:ring-0"
                  />
                  <span className="text-gray-300">Active Database ({currentDatabase || session.database})</span>
                </label>
                <label className="flex items-center space-x-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="grantScope"
                    checked={scope === 'global'}
                    onChange={() => setScope('global')}
                    className="text-blue-600 focus:ring-0"
                  />
                  <span className="text-gray-300">Global (All Databases)</span>
                </label>
              </div>

              {/* Quick Presets */}
              <div className="flex items-center space-x-1.5">
                <span className="text-[11px] text-gray-500">Presets:</span>
                <button
                  onClick={() => applyPreset('read_only')}
                  className="px-2.5 py-1 rounded bg-[#20242b] hover:bg-[#282c34] text-[11px] text-blue-400 border border-[#2c313a] transition"
                >
                  Read Only
                </button>
                <button
                  onClick={() => applyPreset('read_write')}
                  className="px-2.5 py-1 rounded bg-[#20242b] hover:bg-[#282c34] text-[11px] text-emerald-400 border border-[#2c313a] transition"
                >
                  Read & Write
                </button>
                <button
                  onClick={() => applyPreset('all')}
                  className="px-2.5 py-1 rounded bg-[#20242b] hover:bg-[#282c34] text-[11px] text-purple-400 border border-[#2c313a] transition"
                >
                  All
                </button>
              </div>
            </div>

            {/* Privileges Matrix */}
            <div className="p-4 rounded-xl bg-[#181b1f] border border-[#2c313a] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-gray-300 flex items-center space-x-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
                  <span>Access Privileges</span>
                </span>
                <label className="flex items-center space-x-2 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={isSuperuser}
                    onChange={e => setIsSuperuser(e.target.checked)}
                    className="rounded border-[#2c313a] bg-[#121417] text-amber-500 focus:ring-0"
                  />
                  <span className="text-amber-400 font-bold">Grant Superuser / Admin Privileges</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                {COMMON_PRIVILEGES.map(priv => {
                  const checked = selectedPrivileges.has(priv.key) || isSuperuser;
                  return (
                    <div
                      key={priv.key}
                      onClick={() => !isSuperuser && togglePrivilege(priv.key)}
                      className={`p-2.5 rounded-lg border flex items-center justify-between cursor-pointer transition select-none ${
                        checked
                          ? 'bg-blue-50 border-blue-400 text-blue-900 dark:bg-blue-600/10 dark:border-blue-500/40 dark:text-blue-200 font-semibold shadow-sm'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:text-slate-900 dark:bg-[#121417] dark:border-[#2c313a] dark:text-gray-400 dark:hover:text-gray-200'
                      } ${isSuperuser ? 'opacity-60 cursor-not-allowed' : ''}`}
                    >
                      <div className="flex items-center space-x-2 font-mono">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isSuperuser}
                          onChange={() => {}}
                          className="rounded border-slate-300 dark:border-[#2c313a] accent-blue-600 text-blue-600 focus:ring-0 pointer-events-none"
                        />
                        <span className="font-semibold">{priv.key}</span>
                      </div>
                      <span className="text-[10px] text-slate-500 dark:text-gray-500">{priv.label.split('(')[1]?.replace(')', '')}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Current Granted Privileges Inspector */}
            {!isCreatingNew && selectedUser && (
              <div className="p-4 rounded-xl bg-[#181b1f] border border-[#2c313a] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-300 flex items-center space-x-2">
                    <Shield className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Current Database Privileges</span>
                  </span>
                  <div className="flex items-center space-x-2">
                    {!isPG && mysqlGrants.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowRawGrants(prev => !prev)}
                        className="px-2 py-1 rounded bg-[#20242b] hover:bg-[#282c34] text-[10px] text-gray-300 border border-[#2c313a] transition"
                      >
                        {showRawGrants ? 'Structured' : 'Raw SQL'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => loadUserPrivileges(selectedUser)}
                      disabled={isLoadingPrivs}
                      className="p-1 rounded bg-[#20242b] hover:bg-[#282c34] text-gray-400 hover:text-white border border-[#2c313a] transition disabled:opacity-50"
                      title="Refresh Privileges"
                    >
                      <RotateCcw className={`w-3.5 h-3.5 ${isLoadingPrivs ? 'animate-spin text-blue-400' : ''}`} />
                    </button>
                  </div>
                </div>

                {privError ? (
                  <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-800/70 text-rose-300 text-[11px] font-mono">
                    {privError}
                  </div>
                ) : isLoadingPrivs ? (
                  <div className="text-center py-4 text-xs text-gray-500">Inspecting privileges...</div>
                ) : isPG ? (
                  <div className="space-y-3">
                    {pgRoleMeta && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                        {pgRoleMeta.isSuper && <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">SUPERUSER</span>}
                        {pgRoleMeta.canCreateDb && <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30">CREATEDB</span>}
                        {pgRoleMeta.canCreateRole && <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">CREATEROLE</span>}
                        {pgRoleMeta.bypassRls && <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30">BYPASSRLS</span>}
                        {pgRoleMeta.memberOf.map(role => (
                          <span key={role} className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            MEMBER OF: {role}
                          </span>
                        ))}
                      </div>
                    )}

                    {pgDbPrivs.length > 0 && (
                      <div className="max-h-40 overflow-auto rounded-lg border border-[#2c313a]">
                        <table className="w-full text-left font-mono text-[11px]">
                          <thead className="bg-[#141619] text-gray-400 border-b border-[#2c313a] sticky top-0">
                            <tr>
                              <th className="px-2.5 py-1.5">Database</th>
                              <th className="px-2.5 py-1.5 text-center">Owner</th>
                              <th className="px-2.5 py-1.5 text-center">Connect</th>
                              <th className="px-2.5 py-1.5 text-center">Create</th>
                              <th className="px-2.5 py-1.5 text-center">Temp</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#24272e] bg-[#121417]">
                            {pgDbPrivs.map(dbp => (
                              <tr key={dbp.databaseName} className="hover:bg-[#1a1d22]">
                                <td className="px-2.5 py-1 text-gray-200">{dbp.databaseName}</td>
                                <td className="px-2.5 py-1 text-center">{dbp.isOwner ? <span className="text-amber-400">YES</span> : <span className="text-gray-600">-</span>}</td>
                                <td className="px-2.5 py-1 text-center">{dbp.canConnect ? <span className="text-emerald-400">YES</span> : <span className="text-gray-600">-</span>}</td>
                                <td className="px-2.5 py-1 text-center">{dbp.canCreate ? <span className="text-blue-400">YES</span> : <span className="text-gray-600">-</span>}</td>
                                <td className="px-2.5 py-1 text-center">{dbp.canTemp ? <span className="text-gray-300">YES</span> : <span className="text-gray-600">-</span>}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {pgTablePrivs.length > 0 ? (
                      <div className="max-h-44 overflow-auto rounded-lg border border-[#2c313a]">
                        <table className="w-full text-left font-mono text-[11px]">
                          <thead className="bg-[#141619] text-gray-400 border-b border-[#2c313a] sticky top-0">
                            <tr>
                              <th className="px-2.5 py-1.5">Table ({currentDatabase || session.database})</th>
                              <th className="px-2.5 py-1.5">Privileges</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#24272e] bg-[#121417]">
                            {pgTablePrivs.map(tp => (
                              <tr key={`${tp.schema}.${tp.tableName}`} className="hover:bg-[#1a1d22]">
                                <td className="px-2.5 py-1 text-gray-200">{tp.schema}.{tp.tableName}</td>
                                <td className="px-2.5 py-1">
                                  <div className="flex flex-wrap gap-1">
                                    {tp.privileges.map(p => (
                                      <span key={p} className="px-1.5 py-0.2 rounded bg-blue-500/15 text-blue-300 text-[10px]">{p}</span>
                                    ))}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="text-[11px] text-gray-500 font-mono">
                        No explicit table-level grants in "{currentDatabase || session.database}".
                      </div>
                    )}
                  </div>
                ) : mysqlGrants.length === 0 ? (
                  <div className="text-[11px] text-gray-500 font-mono">No grants returned for this user.</div>
                ) : showRawGrants ? (
                  <pre className="p-2.5 rounded-lg bg-[#0f1114] border border-[#2c313a] font-mono text-[11px] text-emerald-300 overflow-auto max-h-48 whitespace-pre-wrap select-text">
                    {mysqlGrants.map(g => g.raw).join('\n')}
                  </pre>
                ) : (
                  <div className="max-h-48 overflow-auto rounded-lg border border-[#2c313a]">
                    <table className="w-full text-left font-mono text-[11px]">
                      <thead className="bg-[#141619] text-gray-400 border-b border-[#2c313a] sticky top-0">
                        <tr>
                          <th className="px-2.5 py-1.5">Scope</th>
                          <th className="px-2.5 py-1.5">Privileges</th>
                          <th className="px-2.5 py-1.5 text-center">Grant Option</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#24272e] bg-[#121417]">
                        {mysqlGrants.map((g, i) => (
                          <tr key={`${g.scope}_${i}`} className="hover:bg-[#1a1d22]">
                            <td className="px-2.5 py-1.5 text-gray-200 whitespace-nowrap">{g.scope}</td>
                            <td className="px-2.5 py-1.5">
                              <div className="flex flex-wrap gap-1">
                                {g.privileges.map(p => (
                                  <span key={p} className="px-1.5 py-0.2 rounded bg-blue-500/15 text-blue-300 text-[10px]">{p}</span>
                                ))}
                              </div>
                            </td>
                            <td className="px-2.5 py-1.5 text-center">
                              {g.withGrantOption ? <span className="text-amber-400">YES</span> : <span className="text-gray-600">-</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Live SQL Preview Toggle */}
            {showSqlPreview && (
              <div className="space-y-2">
                <span className="text-xs text-gray-400 font-mono">SQL Statement Preview:</span>
                <pre className="p-3.5 rounded-xl bg-[#0f1114] border border-[#2c313a] font-mono text-xs text-blue-300 overflow-auto select-text leading-relaxed whitespace-pre-wrap">
                  {generateSQL()}
                </pre>
              </div>
            )}
          </div>
        </div>

        {/* Status / Error Toast */}
        {errorMsg && (
          <div className="px-5 py-2.5 bg-rose-950/80 border-t border-rose-800 text-rose-200 text-xs font-mono flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button onClick={() => setErrorMsg(null)} className="text-rose-400 hover:text-white">✕</button>
          </div>
        )}

        {successMsg && (
          <div className="px-5 py-2 bg-emerald-950/80 border-t border-emerald-800 text-emerald-200 text-xs font-mono flex items-center space-x-2">
            <Check className="w-4 h-4 text-emerald-400" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Modal Bottom Actions */}
        <div className="px-5 py-3 border-t border-[#2c313a] bg-[#141619] flex items-center justify-between">
          <button
            onClick={() => setShowSqlPreview(!showSqlPreview)}
            className="px-3 py-1.5 rounded-lg bg-[#282c34] hover:bg-[#323640] text-gray-300 text-xs font-medium flex items-center space-x-1.5 transition"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>{showSqlPreview ? 'Hide SQL Preview' : 'Show SQL Preview'}</span>
          </button>

          <div className="flex items-center space-x-2.5">
            <button
              onClick={onClose}
              disabled={isExecuting}
              className="px-4 py-1.5 rounded-lg bg-[#282c34] hover:bg-[#323640] text-gray-300 text-xs font-medium transition"
            >
              Close
            </button>
            <button
              onClick={handleApply}
              disabled={isExecuting || !formUsername.trim()}
              className="px-5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center space-x-1.5 transition shadow-md disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{isExecuting ? 'Applying...' : isCreatingNew ? 'Create User' : 'Save Changes'}</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
