export namespace domain {
	
	export class ColumnInfo {
	    name: string;
	    dataType: string;
	    formattedType: string;
	    isNullable: boolean;
	    isPrimaryKey: boolean;
	    defaultValue?: string;
	    charMaxLength?: number;
	    numericPrecision?: number;
	    numericScale?: number;
	    comment?: string;
	    extra?: string;
	
	    static createFrom(source: any = {}) {
	        return new ColumnInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.dataType = source["dataType"];
	        this.formattedType = source["formattedType"];
	        this.isNullable = source["isNullable"];
	        this.isPrimaryKey = source["isPrimaryKey"];
	        this.defaultValue = source["defaultValue"];
	        this.charMaxLength = source["charMaxLength"];
	        this.numericPrecision = source["numericPrecision"];
	        this.numericScale = source["numericScale"];
	        this.comment = source["comment"];
	        this.extra = source["extra"];
	    }
	}
	export class ColumnMetadata {
	    name: string;
	    databaseType: string;
	    goType: string;
	
	    static createFrom(source: any = {}) {
	        return new ColumnMetadata(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.databaseType = source["databaseType"];
	        this.goType = source["goType"];
	    }
	}
	export class SSHTunnelConfig {
	    enabled: boolean;
	    host: string;
	    port: number;
	    user: string;
	    authType: string;
	    keyPath?: string;
	    passphrase?: string;
	    password?: string;
	
	    static createFrom(source: any = {}) {
	        return new SSHTunnelConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.host = source["host"];
	        this.port = source["port"];
	        this.user = source["user"];
	        this.authType = source["authType"];
	        this.keyPath = source["keyPath"];
	        this.passphrase = source["passphrase"];
	        this.password = source["password"];
	    }
	}
	export class ConnectionConfig {
	    id: string;
	    name: string;
	    driver: string;
	    host: string;
	    port: number;
	    user: string;
	    password?: string;
	    database: string;
	    schema?: string;
	    sslMode: string;
	    colorTag: string;
	    environment: string;
	    group?: string;
	    socketPath?: string;
	    ssh: SSHTunnelConfig;
	    // Go type: time
	    createdAt: any;
	    // Go type: time
	    updatedAt: any;
	
	    static createFrom(source: any = {}) {
	        return new ConnectionConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.driver = source["driver"];
	        this.host = source["host"];
	        this.port = source["port"];
	        this.user = source["user"];
	        this.password = source["password"];
	        this.database = source["database"];
	        this.schema = source["schema"];
	        this.sslMode = source["sslMode"];
	        this.colorTag = source["colorTag"];
	        this.environment = source["environment"];
	        this.group = source["group"];
	        this.socketPath = source["socketPath"];
	        this.ssh = this.convertValues(source["ssh"], SSHTunnelConfig);
	        this.createdAt = this.convertValues(source["createdAt"], null);
	        this.updatedAt = this.convertValues(source["updatedAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SortClause {
	    column: string;
	    direction: string;
	
	    static createFrom(source: any = {}) {
	        return new SortClause(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.column = source["column"];
	        this.direction = source["direction"];
	    }
	}
	export class FilterCondition {
	    column: string;
	    operator: string;
	    value: string;
	
	    static createFrom(source: any = {}) {
	        return new FilterCondition(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.column = source["column"];
	        this.operator = source["operator"];
	        this.value = source["value"];
	    }
	}
	export class DataRequest {
	    schema?: string;
	    table: string;
	    page: number;
	    pageSize: number;
	    filters?: FilterCondition[];
	    sorts?: SortClause[];
	
	    static createFrom(source: any = {}) {
	        return new DataRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.schema = source["schema"];
	        this.table = source["table"];
	        this.page = source["page"];
	        this.pageSize = source["pageSize"];
	        this.filters = this.convertValues(source["filters"], FilterCondition);
	        this.sorts = this.convertValues(source["sorts"], SortClause);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DataResponse {
	    columns: ColumnMetadata[];
	    rows: any[];
	    totalRows: number;
	    page: number;
	    pageSize: number;
	    executionTimeMs: number;
	
	    static createFrom(source: any = {}) {
	        return new DataResponse(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.columns = this.convertValues(source["columns"], ColumnMetadata);
	        this.rows = source["rows"];
	        this.totalRows = source["totalRows"];
	        this.page = source["page"];
	        this.pageSize = source["pageSize"];
	        this.executionTimeMs = source["executionTimeMs"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class ForeignKeyInfo {
	    name: string;
	    columnName: string;
	    foreignTable: string;
	    foreignColumn: string;
	    onUpdate: string;
	    onDelete: string;
	
	    static createFrom(source: any = {}) {
	        return new ForeignKeyInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.columnName = source["columnName"];
	        this.foreignTable = source["foreignTable"];
	        this.foreignColumn = source["foreignColumn"];
	        this.onUpdate = source["onUpdate"];
	        this.onDelete = source["onDelete"];
	    }
	}
	export class ImportConnectionsResult {
	    count: number;
	    filePath: string;
	
	    static createFrom(source: any = {}) {
	        return new ImportConnectionsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.count = source["count"];
	        this.filePath = source["filePath"];
	    }
	}
	export class ImportFileInfo {
	    filePath: string;
	    fileName: string;
	    isEncrypted: boolean;
	    size: number;
	
	    static createFrom(source: any = {}) {
	        return new ImportFileInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.filePath = source["filePath"];
	        this.fileName = source["fileName"];
	        this.isEncrypted = source["isEncrypted"];
	        this.size = source["size"];
	    }
	}
	export class IndexInfo {
	    name: string;
	    columns: string[];
	    isUnique: boolean;
	    isPrimary: boolean;
	    indexType: string;
	
	    static createFrom(source: any = {}) {
	        return new IndexInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.columns = source["columns"];
	        this.isUnique = source["isUnique"];
	        this.isPrimary = source["isPrimary"];
	        this.indexType = source["indexType"];
	    }
	}
	export class QueryResult {
	    statementIndex: number;
	    columns: ColumnMetadata[];
	    rows: any[];
	    rowsAffected: number;
	    lastInsertId: number;
	    executionTimeMs: number;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new QueryResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.statementIndex = source["statementIndex"];
	        this.columns = this.convertValues(source["columns"], ColumnMetadata);
	        this.rows = source["rows"];
	        this.rowsAffected = source["rowsAffected"];
	        this.lastInsertId = source["lastInsertId"];
	        this.executionTimeMs = source["executionTimeMs"];
	        this.error = source["error"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RowMutation {
	    type: string;
	    table: string;
	    schema?: string;
	    primaryKeyColumns: string[];
	    primaryKeys: Record<string, any>;
	    values?: Record<string, any>;
	    originalValues?: Record<string, any>;
	
	    static createFrom(source: any = {}) {
	        return new RowMutation(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.type = source["type"];
	        this.table = source["table"];
	        this.schema = source["schema"];
	        this.primaryKeyColumns = source["primaryKeyColumns"];
	        this.primaryKeys = source["primaryKeys"];
	        this.values = source["values"];
	        this.originalValues = source["originalValues"];
	    }
	}
	
	export class SavedQuery {
	    id: string;
	    title: string;
	    queryText: string;
	    driver: string;
	    databaseName: string;
	    // Go type: time
	    createdAt: any;
	    // Go type: time
	    updatedAt: any;
	
	    static createFrom(source: any = {}) {
	        return new SavedQuery(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.queryText = source["queryText"];
	        this.driver = source["driver"];
	        this.databaseName = source["databaseName"];
	        this.createdAt = this.convertValues(source["createdAt"], null);
	        this.updatedAt = this.convertValues(source["updatedAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SessionInfo {
	    sessionId: string;
	    connectionId: string;
	    connectionName: string;
	    driver: string;
	    database: string;
	    schema?: string;
	    // Go type: time
	    connectedAt: any;
	
	    static createFrom(source: any = {}) {
	        return new SessionInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.connectionId = source["connectionId"];
	        this.connectionName = source["connectionName"];
	        this.driver = source["driver"];
	        this.database = source["database"];
	        this.schema = source["schema"];
	        this.connectedAt = this.convertValues(source["connectedAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class TableInfo {
	    name: string;
	    schema: string;
	    type: string;
	    rowCount: number;
	    comment?: string;
	
	    static createFrom(source: any = {}) {
	        return new TableInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.schema = source["schema"];
	        this.type = source["type"];
	        this.rowCount = source["rowCount"];
	        this.comment = source["comment"];
	    }
	}
	export class TableStructure {
	    table: TableInfo;
	    columns: ColumnInfo[];
	    indexes: IndexInfo[];
	    foreignKeys: ForeignKeyInfo[];
	    engine?: string;
	    collation?: string;
	
	    static createFrom(source: any = {}) {
	        return new TableStructure(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.table = this.convertValues(source["table"], TableInfo);
	        this.columns = this.convertValues(source["columns"], ColumnInfo);
	        this.indexes = this.convertValues(source["indexes"], IndexInfo);
	        this.foreignKeys = this.convertValues(source["foreignKeys"], ForeignKeyInfo);
	        this.engine = source["engine"];
	        this.collation = source["collation"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TestConnectionResult {
	    success: boolean;
	    latencyMs: number;
	    serverVersion?: string;
	    message?: string;
	
	    static createFrom(source: any = {}) {
	        return new TestConnectionResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.success = source["success"];
	        this.latencyMs = source["latencyMs"];
	        this.serverVersion = source["serverVersion"];
	        this.message = source["message"];
	    }
	}

}

