-- Capital expenditure and headcount planning. Amounts are integer minor units of the plan currency.

CREATE TABLE IF NOT EXISTS cost_centres (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  label VARCHAR(80) NOT NULL,
  fiscal_year SMALLINT UNSIGNED NOT NULL,
  capex_envelope BIGINT NOT NULL CHECK (capex_envelope >= 0),
  payroll_envelope BIGINT NOT NULL CHECK (payroll_envelope >= 0),
  on_cost_bps INT NOT NULL DEFAULT 2000
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS capex_projects (
  id CHAR(36) NOT NULL PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  cost_centre VARCHAR(32) NOT NULL,
  category VARCHAR(16) NOT NULL,
  cost BIGINT NOT NULL CHECK (cost > 0),
  salvage BIGINT NOT NULL DEFAULT 0,
  life_months SMALLINT UNSIGNED NOT NULL,
  in_service_month CHAR(7) NOT NULL,
  monthly_benefit BIGINT NOT NULL DEFAULT 0,
  justification VARCHAR(500) NOT NULL DEFAULT '',
  status ENUM('SUBMITTED', 'APPROVED', 'REJECTED', 'DEFERRED') NOT NULL DEFAULT 'SUBMITTED',
  score TINYINT UNSIGNED NULL,
  decided_by VARCHAR(64) NULL,
  decision_note VARCHAR(300) NULL,
  proposed_by VARCHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_capex_cc FOREIGN KEY (cost_centre) REFERENCES cost_centres (code),
  KEY idx_capex_cc_status (cost_centre, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One scorecard per reviewer per project; a reviewer can revise their own ratings.
CREATE TABLE IF NOT EXISTS capex_reviews (
  project_id CHAR(36) NOT NULL,
  reviewer VARCHAR(64) NOT NULL,
  ratings JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (project_id, reviewer),
  CONSTRAINT fk_review_project FOREIGN KEY (project_id) REFERENCES capex_projects (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS positions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  cost_centre VARCHAR(32) NOT NULL,
  role_code VARCHAR(32) NOT NULL,
  grade CHAR(2) NOT NULL,
  monthly_salary BIGINT NOT NULL CHECK (monthly_salary > 0),
  start_month CHAR(7) NOT NULL,
  end_month CHAR(7) NULL,
  status ENUM('PLANNED', 'CANCELLED') NOT NULL DEFAULT 'PLANNED',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_position_cc FOREIGN KEY (cost_centre) REFERENCES cost_centres (code),
  KEY idx_position_cc (cost_centre, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A locked month accepts no new plan lines that start in it.
CREATE TABLE IF NOT EXISTS period_locks (
  month CHAR(7) NOT NULL PRIMARY KEY,
  locked_by VARCHAR(64) NOT NULL,
  locked_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
