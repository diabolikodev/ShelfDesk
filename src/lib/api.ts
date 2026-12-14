import { nativeMessage } from "./i18n";
import { invoke as nativeInvoke } from "@tauri-apps/api/core";
import type { SessionStatus, Activity, TrashRow } from "../types";

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try { return await nativeInvoke<T>(command, args); }
  catch (error) {
    if (String(error).includes("Per modificare il catalogo devi sbloccare")) window.dispatchEvent(new Event("management-required"));
    throw typeof error === "string" ? nativeMessage(error) : error;
  }
}
import type {
  BookDetail,
  BookInput,
  BookRow,
  ImportSubmission,
  ImportDestination,
  LocationRow,
  MergeInput,
  Stats,
} from "../types";

export const api = {
  session: () => invoke<SessionStatus>("session_status"),
  createPin: (pin: string, confirmation: string) => invoke<SessionStatus>("create_management_pin", { pin, confirmation }),
  unlock: (pin: string) => invoke<SessionStatus>("unlock_management", { pin }),
  lock: () => invoke<SessionStatus>("lock_management"),
  touch: () => invoke<void>("touch_management"),
  changePin: (current: string, pin: string, confirmation: string) => invoke<void>("change_management_pin", { current, pin, confirmation }),
  activity: () => invoke<Activity[]>("recent_activity"),
  trash: () => invoke<TrashRow[]>("list_trash"),
  restoreTrash: (ids: number[]) => invoke<void>("restore_trash", { ids }),
  purgeTrash: (ids: number[]) => invoke<void>("purge_trash", { ids, confirmed: true }),
  emptyTrash: (confirmation: string) => invoke<void>("empty_trash", { confirmation }),
  backupStatus: () => invoke<{directory: string; error: string | null}>("backup_status"),
  stats: () => invoke<Stats>("get_stats"),
  books: (args?: {
    query?: string;
    locationId?: number | null;
    genre?: string | null;
    isbnState?: string | null;
  }) =>
    invoke<BookRow[]>("list_books", {
      query: args?.query || null,
      locationId: args?.locationId ?? null,
      genre: args?.genre || null,
      isbnState: args?.isbnState || null,
    }),
  recentBooks: (limit = 5) => invoke<BookRow[]>("recent_books", { limit }),
  book: (id: number) => invoke<BookDetail>("get_book", { id }),
  createBook: (input: BookInput) => invoke<number>("create_book", { input }),
  updateBook: (id: number, input: BookInput) => invoke<void>("update_book", { id, input }),
  deleteBooks: (ids: number[]) => invoke<void>("delete_books", { ids }),
  moveBooks: (ids: number[], locationId: number) => invoke<void>("move_books", { ids, locationId }),
  mergeBooks: (input: MergeInput) => invoke<number>("merge_books", { input }),
  locations: () => invoke<LocationRow[]>("list_locations"),
  genres: () => invoke<string[]>("list_genres"),
  createLocation: (name: string, description: string) =>
    invoke<number>("create_location", { name, description }),
  updateLocation: (id: number, name: string, description: string, sortOrder: number) =>
    invoke<void>("update_location", { id, name, description, sortOrder }),
  deleteLocation: (id: number, moveTo: number | null) =>
    invoke<void>("delete_location", { id, moveTo }),
  importBooks: (rows: ImportSubmission[], destination: ImportDestination) =>
    invoke<number>("import_books", { rows, destination }),
  readTextFile: (path: string) => invoke<string>("read_text_file", { path }),
  writeTextFile: (path: string, contents: string) => invoke<void>("write_text_file", { path, contents }),
  writeBinaryFile: (path: string, bytes: number[]) => invoke<void>("write_binary_file", { path, bytes }),
  backup: (destination: string) => invoke<void>("backup_database", { destination }),
  restore: (source: string) => invoke<void>("restore_database", { source }),
};
