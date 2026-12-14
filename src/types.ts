export type PageKey =
  | "home"
  | "catalog"
  | "locations"
  | "import"
  | "export"
  | "backup"
  | "trash"
  | "about";

export interface Stats {
  titles: number;
  volumes: number;
  locations: number;
  isbn_present: number;
}

export interface Placement {
  location_id: number;
  location_name: string;
  quantity: number;
}

export interface BookRow {
  id: number;
  title: string;
  author: string | null;
  publisher: string | null;
  year: number | null;
  genre: string | null;
  isbn: string | null;
  notes: string | null;
  location_names: string;
  location_ids: number[];
  total_quantity: number;
  created_at: string;
}

export interface BookDetail extends BookRow {
  placements: Placement[];
}

export interface BookInput {
  title: string;
  author: string;
  publisher: string;
  year: number | null;
  genre: string;
  isbn: string;
  notes: string;
  placements: Array<{ location_id: number; quantity: number }>;
}

export type MergeField = "title" | "author" | "publisher" | "year" | "genre" | "isbn" | "notes";
export interface MergeInput {
  first_id: number;
  second_id: number;
  choices: Record<MergeField, number>;
  expected: BookDetail[];
}

export type CatalogSort = "title_asc" | "title_desc" | "author_asc" | "author_desc" | "year_desc" | "year_asc" | "quantity_desc" | "quantity_asc" | "recent";
export type MissingField = "author" | "publisher" | "year" | "genre";
export interface CatalogFilters {
  locationId: number | null;
  genre: string;
  isbnState: "" | "present" | "missing";
  author: string;
  publisher: string;
  yearFrom: number | null;
  yearTo: number | null;
  includeUnknownYear: boolean;
  quantity: "" | "one" | "multiple";
  missing: MissingField[];
  notes: "" | "with" | "without";
}

export interface LocationRow {
  id: number;
  name: string;
  description: string | null;
  sort_order: number;
  book_count: number;
  volume_count: number;
  trash_volume_count?: number;
}

export interface AppInfo {
  app_name: string;
  organization_name: string;
  library_name: string;
  developer_name: string;
  developer_site: string;
  export_title: string;
}

export interface SessionStatus { configured: boolean; unlocked: boolean; retry_after_seconds: number }
export interface Activity { id: number; timestamp: string; action: string; description: string }
export interface TrashRow {
  id: number; title: string; author: string | null; isbn: string | null; deleted_at: string;
  location_names: string; total_quantity: number;
}

export interface ImportRow {
  number?: string;
  title: string;
  author?: string;
  publisher?: string;
  year?: number | null;
  genre?: string;
  isbn?: string;
  location_name: string;
  quantity: number;
  notes?: string;
}

export type ImportAction = "skip" | "copy" | "new";

export interface ImportEntry extends ImportRow {
  key: number;
  included: boolean;
  action?: ImportAction;
  copy_book_id?: number;
}

export interface ImportSubmission extends ImportRow {
  key: number;
  action: ImportAction;
  duplicate_ids: number[];
  duplicate_row_keys: number[];
  copy_book_id?: number;
  copy_row_key?: number;
}

export interface ImportDestination {
  mode: "manual" | "csv";
  location_name: string;
}
