# Architecture Specification: Hybrid Authentication & Hub-Level RBAC

## 1. Executive Summary & Objective

This document defines the architectural blueprint for introducing multi-tier authentication and fine-grained Role-Based Access Control (RBAC) to the Hub reporting platform.

### Current Limitations
- **Firebird / ecalc ERP Coupling:** Login is exclusively delegated to the Firebird gateway (`backend/firebird_gateway.py`).
- **Access Blindspot:** Non-ERP staff, management executives, and external clients cannot log in without purchasing unnecessary ERP seats or modifying the production ERP database.
- **Uniform Privilege:** Any authenticated user possesses uniform access across all sectors, process groups, and reports without restrictions or data fencing.

### Target Architecture
A **Hybrid Authentication & Native RBAC** model that:
1. Retains Firebird ERP credential verification for existing operators.
2. Introduces an internal user registry in the Hub database (PostgreSQL / SQLite) for non-ERP users.
3. Issues unified JWT / secure session credentials encapsulating identity, roles, and allowed scopes.
4. Enforces resource-level (Sector, Process Group, Report) and parameter-level (e.g., locking client ID `cliprinc`) access restrictions before executing queries or rendering reports.

---

## 2. System Architecture & Boundaries

```
                 +-------------------------------------------+
                 |               Client (SPA)               |
                 +---------------------+---------------------+
                                       |
                   POST /api/auth/login (credentials)
                                       v
                 +-------------------------------------------+
                 |            Hub Backend Server             |
                 |             (Express / Node)              |
                 +---------------------+---------------------+
                                       |
                   1. Check Hub DB for matching user
                                       |
                   +-------------------+-------------------+
                   |                                       |
        [User found in Hub DB]                  [User not in Hub DB]
                   |                                       |
        2a. Validate bcrypt hash                           |
                   |                                       v
                   |                         2b. Query Firebird Gateway
                   |                             (backend/firebird_gateway.py)
                   |                                       |
                   +-------------------+-------------------+
                                       |
                        3. Resolve Roles & Permissions
                                       |
                        4. Issue Signed Hub JWT Token
                                       v
                 +-------------------------------------------+
                 |            Access Enforcement             |
                 |   - Role check (Admin/Manager/Viewer)     |
                 |   - Scope check (Sector / Group / Report) |
                 |   - Criterion lockdown (e.g. cliprinc)    |
                 +-------------------------------------------+
```

---

## 3. Database Schema Design (PostgreSQL / SQLite Compatible)

All access control metadata resides exclusively within the Hub database to ensure zero schema drift or write operations against the external Firebird ERP.

### 3.1 `hub_users`
Stores local credentials and profile overrides for all users (both local-only and ERP-linked).

```sql
CREATE TABLE hub_users (
    id VARCHAR(64) PRIMARY KEY,
    username VARCHAR(100) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE,
    password_hash VARCHAR(255),          -- NULL if strictly Firebird-authenticated
    auth_provider VARCHAR(20) NOT NULL,  -- 'local' | 'firebird' | 'hybrid'
    full_name VARCHAR(150),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

### 3.2 `hub_roles`
Defines available system roles.

```sql
CREATE TABLE hub_roles (
    id VARCHAR(32) PRIMARY KEY,          -- 'admin' | 'manager' | 'viewer' | 'restricted_client'
    name VARCHAR(100) NOT NULL,
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

### 3.3 `hub_user_roles`
Associates users with one or more roles.

```sql
CREATE TABLE hub_user_roles (
    user_id VARCHAR(64) NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
    role_id VARCHAR(32) NOT NULL REFERENCES hub_roles(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, role_id)
);
```

### 3.4 `hub_user_resource_permissions`
Maps fine-grained resource permissions to users.

```sql
CREATE TABLE hub_user_resource_permissions (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
    resource_type VARCHAR(20) NOT NULL,  -- 'sector' | 'group' | 'report'
    resource_id VARCHAR(64) NOT NULL,    -- References Sector.id, ProcessGroup.id, or Report.id
    access_level VARCHAR(20) NOT NULL,   -- 'view' | 'execute' | 'manage'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

### 3.5 `hub_data_restriction_policies`
Enforces row- and parameter-level query criteria lockdown for multi-tenant or client segregation.

```sql
CREATE TABLE hub_data_restriction_policies (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
    criterion_key VARCHAR(50) NOT NULL,  -- e.g. 'cliprinc', 'setor_id', 'vendedor_id'
    enforced_value VARCHAR(255) NOT NULL,
    is_locked BOOLEAN DEFAULT TRUE,       -- User cannot alter this parameter in UI/API
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

---

## 4. Authentication Pipeline

### 4.1 Login Sequence
1. **Client Submission:** Client sends `{ username, password }` to `POST /api/auth/login`.
2. **Local Registry Check:**
   - Query `hub_users` where `username = :username` and `is_active = true`.
   - If user exists and has a non-null `password_hash`: verify via constant-time password comparison (`bcrypt.compare`).
3. **Firebird ERP Gateway Fallback:**
   - If user is not present locally, or if `auth_provider` is `'firebird'`:
   - Delegate verification to `firebird_gateway.py:login` via internal IPC/HTTP call.
   - If Firebird validates successfully and user does not yet exist in `hub_users`, automatically provision a `hub_users` record with `auth_provider = 'firebird'` and assign the default `'viewer'` role (JIT Provisioning).
4. **Token Generation:**
   - Compile claims: `userId`, `username`, `roles`, `permissions`, and `lockedCriteria`.
   - Issue a signed JWT token stored in an `HttpOnly`, `SameSite=Strict`, `Secure` cookie.

### 4.2 Token Payload Structure (Zod Schema Contract)
```typescript
import { z } from 'zod';

export const HubJwtPayloadSchema = z.object({
  sub: z.string(),
  username: z.string(),
  roles: z.array(z.string()),
  scopes: z.object({
    sectors: z.array(z.string()).optional(),
    groups: z.array(z.string()).optional(),
    reports: z.array(z.string()).optional(),
  }),
  dataRestrictions: z.record(z.string(), z.string()), // e.g. { cliprinc: "1042" }
  iat: z.number(),
  exp: z.number(),
});

export type HubJwtPayload = z.infer<typeof HubJwtPayloadSchema>;
```

---

## 5. Authorization & Access Restrictions Engine

### 5.1 Role Hierarchy & Default Capabilities
| Role | Sector / Group Config | Report Creation & Editing | Run Permitted Reports | Data-Level Lockdown |
| :--- | :---: | :---: | :---: | :---: |
| **Admin** | Full (`RW`) | Full (`RW`) | All | None |
| **Manager** | View Only (`R`) | View Only (`R`) | Assigned Sectors | Optional |
| **Viewer** | Hidden | Hidden | Assigned Reports | Optional |
| **Restricted Client** | Hidden | Hidden | Assigned Reports Only | **Mandatory** (`cliprinc` enforced) |

### 5.2 Middleware Enforcement Layers

#### Layer 1: Route Authentication (`authenticateToken`)
- Validates the incoming JWT cookie or Authorization header.
- Rejects expired or tampered signatures immediately with HTTP `401 Unauthorized`.
- Attaches the parsed `HubJwtPayload` to the request context (`req.user`).

#### Layer 2: Role & Resource Authorization (`requireReportAccess`)
- Intercepts requests to `/api/reports/:id/run` or `/api/reports/:id/data`.
- If user has the `Admin` role: allow immediately.
- Otherwise: checks if the report ID, or the report's parent `groupId` / `sectorId`, is explicitly present in `req.user.scopes`.
- If not present: rejects with HTTP `403 Forbidden`.

#### Layer 3: Query Parameter Sanitization & Enforced Criteria Lockdown
- Intercepts the query payload sent to the SQL engine or Firebird gateway.
- For each entry in `req.user.dataRestrictions`:
  - Force-inject or overwrite the parameter key-value pair in `params`.
  - Strip any user-supplied attempt to manipulate or bypass that parameter.
  - Ensures queries such as `SELECT ... WHERE cliprinc = :cliprinc` cannot leak neighboring customer data.

---

## 6. Audit Logging & Compliance

To maintain enterprise accountability:
- Log all login attempts (success and failure) with origin IP, username, and provider (`local` vs `firebird`).
- Maintain an immutable audit record in `logAudit(user, action, details)` whenever:
  - User permissions or roles are granted or revoked.
  - Reports are executed with enforced restriction parameters.
  - Parameter tampering or unauthorized access attempts are intercepted.

---

## 7. Implementation & Rollout Roadmap

1. **Phase 1: Database Migration**
   - Apply migration scripts adding `hub_users`, `hub_roles`, `hub_user_roles`, `hub_user_resource_permissions`, and `hub_data_restriction_policies`.
   - Seed default roles: `admin`, `manager`, `viewer`, `restricted_client`.
   - Seed an initial local administrator user.

2. **Phase 2: Backend Auth & Hybrid Router**
   - Implement `authRoutes.ts` with `/api/auth/login`, `/api/auth/logout`, and `/api/auth/me`.
   - Implement `authMiddleware.ts` with JWT verification and permission checks.
   - Refactor `backend/server.js` report execution routes to enforce `requireReportAccess` and criteria lockdown.

3. **Phase 3: Frontend Integration**
   - Update `Login.tsx` to handle authentication against the new `/api/auth/login` endpoint.
   - Update `Header.tsx` and report navigation to hide administrative menus for non-admin roles.
   - Conditionally render locked parameters in `RunReportModal.tsx` as disabled badges for restricted clients.

4. **Phase 4: User & Permission Management UI**
   - Provide an administrative modal for managing users, assigning roles, binding sector/report scopes, and configuring tenant restriction keys.