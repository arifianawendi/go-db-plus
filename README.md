# Go DB Plus (GoDBPlus)

**Go DB Plus** is a lightweight, high-performance native desktop database management application for **MySQL** and **PostgreSQL**. Built with **Go**, **Wails v2**, **React**, and **TypeScript**, it features a clean, modern interface.

---

## Key Features

- **Multi-Database & SSH Tunneling**: Connects directly to **MySQL** and **PostgreSQL** or securely through an **SSH Tunnel**.
- **Data Grid & Inline Editing**:
  - Virtualized table rendering for smooth performance on large datasets.
  - Insert, update, and delete rows with staged changes and **Preview SQL** before committing in a single atomic transaction.
  - Filtering, sorting, **Row Inspector**, **Foreign Key** navigation, and cell context menu helpers (UUID v4/v7, Timestamp, NULL, Empty String, Boolean).
- **Table Structure & Designer**: View, create, and alter table schemas (columns, primary keys, indexes, and foreign keys).
- **SQL Query Editor**: CodeMirror-powered SQL editor, **Saved Queries** management, and inline result editing.
- **Import & Export**: Import data from CSV, Excel (`.xlsx`), JSON, or SQL, and export table data.
- **Database Utilities**:
  - **Dump / Restore** (Database backup and restore).
  - **User & Privilege Manager**.
  - **Database Switcher** (`Cmd/Ctrl + K`) and **Quick Open Table** (`Cmd/Ctrl + P`).
  - **Dark** and **Light Mode** themes.

---

## Tech Stack

- **Backend**: Go (`go 1.26`), Wails v2, `pgx/v5` (PostgreSQL), `go-sql-driver/mysql` (MySQL), `modernc.org/sqlite` (local configuration storage).
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, CodeMirror, TanStack Virtual & Table.

---

## Development & Build

### Run in Development Mode
```bash
wails dev
```

### Run Backend Unit Tests
```bash
go test ./internal/...
```

### Production Build
To build the standard Wails production package:
```bash
wails build
```

To build the application and package a macOS `.dmg` installer (defaults to `darwin/arm64`):
```bash
./build_dmg.sh
```
The output installer will be generated at `build/bin/Go DB Plus.dmg`.

---

## License & Attribution

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.

It is **free to use, copy, modify, merge, and redistribute** for personal or commercial purposes, **provided that proper attribution to the original developer is retained** in all copies or derivative works:

- **Original Developer**: **Wendi Arifiana** (`arifianawendi`)
- **Email**: [wendi.arifiana27@gmail.com](mailto:wendi.arifiana27@gmail.com)
