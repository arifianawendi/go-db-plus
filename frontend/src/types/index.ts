import { domain } from '../../wailsjs/go/models';

export type TabType = 'table' | 'query' | 'structure';

export interface WorkspaceTab {
  id: string;
  title: string;
  type: TabType;
  schema: string;
  tableName?: string;
  query?: string;
  results?: domain.QueryResult[];
  activeResultTab?: number;
  initialFilter?: domain.FilterCondition;
}

export interface StagedCellChange {
  rowKey: string;
  column: string;
  oldValue: any;
  newValue: any;
}

export interface StagedRowState {
  type: 'insert' | 'update' | 'delete';
  table: string;
  schema: string;
  primaryKeys: Record<string, any>;
  values: Record<string, any>;
  originalValues?: Record<string, any>;
}
