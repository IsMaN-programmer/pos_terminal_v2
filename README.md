
<div align="center">

<img src="./public/pos-design/app-icon.png" width="110" alt="POS Terminal Logo"/>

# POS Terminal V2

### Cross-Platform Restaurant Management System

A point-of-sale system designed to streamline restaurant operations, manage orders, automate workflows, and connect cashiers, waiters, and kitchen staff.

![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-47848F?style=for-the-badge&logo=electron&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Android](https://img.shields.io/badge/Android-3DDC84?style=for-the-badge&logo=android&logoColor=white)

![Version](https://img.shields.io/github/package-json/v/IsMaN-programmer/pos_terminal_v2?style=flat-square)
![Release](https://img.shields.io/github/v/release/IsMaN-programmer/pos_terminal_v2?style=flat-square)
![Last Commit](https://img.shields.io/github/last-commit/IsMaN-programmer/pos_terminal_v2?style=flat-square)
![Repo Size](https://img.shields.io/github/repo-size/IsMaN-programmer/pos_terminal_v2?style=flat-square)

[Overview](#overview) ·
[Features](#features) ·
[Tech Stack](#tech-stack) ·
[Installation](#installation) ·
[Releases](https://github.com/IsMaN-programmer/pos_terminal_v2/releases)

</div>

---

## Overview

POS Terminal V2 is a cross-platform Point of Sale
(POS) application designed for restaurants, cafés,
and food service businesses.

The system combines order processing, table
management, kitchen communication, inventory
control, payment workflows, fiscal integration,
and administrative tools within a unified
application.

Built with React, TypeScript, Electron, and
Capacitor, the application shares a common
frontend across Windows and Android while
supporting platform-specific capabilities.

## Features

### Point of Sale

- Order creation and management
- Interactive restaurant table map
- Table reservations and transfers
- Menu categories and product modifiers
- Cashier payment workflows
- Receipt generation and printing
- Order history and status tracking
- Barcode and QR code scanning

### Restaurant Management

- Branch management
- Staff and role management
- PIN-based staff authentication
- Menu and ingredient management
- Inventory and stock tracking
- Shift management
- Salary management
- Administrative dashboard

### Kitchen Management

- Kitchen Display System (KDS)
- Order routing to the kitchen
- Kitchen ticket generation
- Order preparation status tracking
- Waiter and kitchen communication

### Fiscal & Hardware Integration

- Fiscal module integration on desktop
- VAT calculation
- Fiscal receipt processing
- Z-report management
- ESC/POS thermal printing
- Bluetooth printing on Android
- USB barcode scanner support on desktop
- Camera-based barcode scanning on Android

### Synchronization & Localization

- Socket.IO-based real-time communication
- Local data persistence
- Cabinet API integration
- Terminal synchronization
- Application update mechanism
- Russian, Uzbek, and English localization

## Supported Platforms

| Platform | Technology | Support |
|----------|------------|---------|
| Windows | Electron | Desktop application |
| Android | Capacitor | Mobile application |
| Web | React + Vite | Development interface |

Platform-specific functionality depends on
hardware availability and configuration.

## Tech Stack

### Frontend

![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat-square&logo=css3&logoColor=white)

### Backend & Database

![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white)
![Socket.io](https://img.shields.io/badge/Socket.IO-010101?style=flat-square&logo=socketdotio&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white)

### Desktop & Mobile

![Electron](https://img.shields.io/badge/Electron-47848F?style=flat-square&logo=electron&logoColor=white)
![Capacitor](https://img.shields.io/badge/Capacitor-119EFF?style=flat-square&logo=capacitor&logoColor=white)
![Android Studio](https://img.shields.io/badge/Android_Studio-3DDC84?style=flat-square&logo=androidstudio&logoColor=white)

### Technology Overview

| Technology | Purpose |
|------------|---------|
| React | User interface |
| TypeScript | Type-safe frontend development |
| Vite | Development server and build tool |
| Node.js | Backend runtime |
| Express | REST API |
| Socket.IO | Real-time communication |
| sql.js | SQLite-based local database |
| Electron | Windows desktop application |
| Capacitor | Native Android integration |
| Electron Builder | Desktop packaging |
| Electron Updater | Application updates |
| ML Kit | Mobile barcode scanning |
| ESC/POS | Thermal receipt printing |

## Architecture

```mermaid
flowchart TD
    A[React + TypeScript UI]
    A --> B[Electron Desktop]
    A --> C[Capacitor Android]
    B --> D[Node.js + Express]
    D --> E[(SQLite / sql.js)]
    D --> F[Socket.IO]
    D --> G[Printers and Fiscal Hardware]
    C --> H[Local Device Storage]
    C --> I[Bluetooth Printer]
    C --> J[ML Kit Scanner]
    B --> K[Cabinet API]
    C --> K
```

The project uses a shared frontend with
platform-specific integrations for desktop
and mobile environments.

The desktop application includes a local
Express backend and SQLite-based persistence.
Android uses native capabilities and local
device storage, with synchronization depending
on the application configuration.

## Project Structure

```text
pos_terminal_v2/
├── android/             # Native Android project
├── assets/              # Application assets
├── backend/
│   └── server/          # Backend server
│       ├── index.js     # Server entry point
│       ├── db.js        # Database layer
│       ├── config.js    # Terminal configuration
│       ├── kitchen.js   # Kitchen operations
│       ├── network.js   # Terminal networking
│       ├── escpos.js    # Thermal printing
│       └── zReports.js  # Fiscal reporting
├── docs/                # Technical documentation
├── electron/            # Desktop integration
├── public/              # Static assets
├── scripts/             # Development utilities
├── src/
│   ├── components/      # UI components
│   ├── data/            # Types and data models
│   ├── services/        # Application services
│   ├── utils/           # Shared utilities
│   ├── assets/          # Frontend assets
│   ├── App.tsx          # Main application
│   ├── Login.tsx        # Authentication
│   ├── PinScreen.tsx    # Staff PIN access
│   └── i18n.ts          # Localization
├── capacitor.config.ts
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## Installation

### Prerequisites

- Node.js and npm
- Git
- Windows for desktop installer builds
- Android Studio, Android SDK, and a compatible
  JDK for Android builds

### Clone the repository

```bash
git clone https://github.com/IsMaN-programmer/pos_terminal_v2.git
cd pos_terminal_v2
```

### Install dependencies

```bash
npm install
```

### Start development servers

```bash
npm run dev
```

This command starts both the frontend
and backend development servers.

| Service | Address |
|---------|---------|
| Frontend | http://localhost:8080 |
| Backend | http://localhost:5000 |

### Build the application

```bash
npm run build
```

### Start the backend

```bash
npm run start
```

## Desktop Application

### Run Electron locally

```bash
npm run electron:dev
```

### Generate a Windows installer

```bash
npm run dist:win
```

The generated installer is placed in
the `release/` directory.

## Android Application

Synchronize the web application with
the native Android project:

```bash
npm run mobile:sync
```

Open the Android project:

```bash
npm run mobile:open
```

Build the APK using Android Studio or Gradle:

```bash
cd android
./gradlew assembleDebug
```

On Windows:

```powershell
cd android
.\gradlew.bat assembleDebug
```

The debug APK is generated at:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

For more information, see the
[Android build documentation](docs/mobile-apk.md).

## Available Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start frontend and backend |
| `npm run build` | Compile and build frontend |
| `npm run start` | Start backend server |
| `npm run electron:dev` | Launch desktop application |
| `npm run dist` | Package desktop application |
| `npm run dist:win` | Build Windows installer |
| `npm run mobile:sync` | Synchronize Android project |
| `npm run mobile:open` | Open Android Studio |
| `npm run publish` | Build and publish desktop release |

Publishing requires appropriate GitHub
credentials and repository permissions.

## Localization

The application supports three languages:

| Language | Code |
|----------|------|
| Russian | RU |
| Uzbek | UZ |
| English | EN |

## Configuration & Data

Local databases, environment variables, and
terminal configuration files are excluded
from version control.

- Keep credentials and configuration private.
- Configure printers and terminal settings
  for your specific environment.
- External API functionality requires
  appropriate account access.
- Back up operational data before updating
  or migrating an existing installation.

## Platform Limitations

Direct fiscal hardware operations are
not fully available on Android.

Hardware integration, printer compatibility,
and synchronization should be validated
on the target devices before deployment.

## Documentation

- [Android APK Build Guide](docs/mobile-apk.md)
- [Mobile Waiter Documentation](docs/mobile-waiter.md)

## Downloads & Releases

Application releases and installation packages
are available through GitHub Releases.

<div align="center">

[![Download](https://img.shields.io/badge/Download-Latest_Release-238636?style=for-the-badge&logo=github&logoColor=white)](https://github.com/IsMaN-programmer/pos_terminal_v2/releases/latest)

</div>

## Author

**IsMaN — Sardor Ismanov**

Full-Stack Developer | AI & Technology Enthusiast

[![GitHub](https://img.shields.io/badge/GitHub-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/IsMaN-programmer)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-0077B5?style=for-the-badge&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/sardor-ismanov-a27b3b3a7/)
[![Telegram](https://img.shields.io/badge/Telegram-229ED9?style=for-the-badge&logo=telegram&logoColor=white)](https://t.me/IsMaN_Official)

---

<div align="center">

**POS Terminal V2**

*Designed to simplify restaurant operations.*

Made by **IsMaN**

</div>
