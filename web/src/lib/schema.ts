/**
 * Esquema de la base de datos. Idempotente (create … if not exists) para que
 * el arranque lo aplique siempre.
 */
export const SCHEMA_SQL = /* sql */ `
create table if not exists members (
  id serial primary key,
  name text not null,
  role text not null check (role in ('adult','child')),
  birthdate date,
  color text not null default '#7c9cff',
  emoji text not null default '🙂',
  telegram_user_id text,
  allergies text
);

create table if not exists stores (
  id serial primary key,
  name text not null unique,
  color text not null default '#888',
  sort int not null default 0
);

create table if not exists shopping_items (
  id serial primary key,
  name text not null,
  quantity text,
  store_id int references stores(id) on delete set null,
  added_by int references members(id) on delete set null,
  checked boolean not null default false,
  in_cart boolean not null default false,
  created_at timestamptz not null default now(),
  checked_at timestamptz
);

create table if not exists staples (
  id serial primary key,
  name text not null unique,
  emoji text not null default '🛒',
  store_id int references stores(id) on delete set null
);

create table if not exists pantry (
  id serial primary key,
  name text not null unique,
  status text not null default 'ok' check (status in ('ok','low','out')),
  quantity_level int not null default 100 check (quantity_level >= 0 and quantity_level <= 100),
  updated_at timestamptz not null default now()
);

create table if not exists tasks (
  id serial primary key,
  title text not null,
  assignee_id int references members(id) on delete set null,
  due_date date,
  recurrence text check (recurrence in ('daily','weekly','monthly')),
  done boolean not null default false,
  done_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists events (
  id serial primary key,
  source text not null default 'manual',
  external_id text unique,
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  all_day boolean not null default false,
  member_id int references members(id) on delete set null,
  location text
);

create table if not exists school_run_defaults (
  weekday int primary key check (weekday between 1 and 5),
  dropoff_id int references members(id) on delete set null,
  pickup_id int references members(id) on delete set null
);

create table if not exists school_run_overrides (
  date date primary key,
  dropoff_id int references members(id) on delete set null,
  pickup_id int references members(id) on delete set null,
  note text
);

create table if not exists health_items (
  id serial primary key,
  member_id int references members(id) on delete cascade,
  kind text not null check (kind in ('vacuna','pediatra','medicacion','otro')),
  title text not null,
  due_date date,
  notes text,
  done boolean not null default false
);

create table if not exists school_menu (
  date date primary key,
  lunch text not null,
  dinner_recommendation text
);

create table if not exists dinner_plans (
  date date not null,
  option text not null check (option in ('mambo','estandar')),
  title text not null,
  description text,
  chosen boolean not null default false,
  primary key (date, option)
);

create table if not exists briefings (
  id serial primary key,
  kind text not null check (kind in ('evening','morning')),
  for_date date not null,
  content text not null,
  created_at timestamptz not null default now()
);

create table if not exists settings (
  key text primary key,
  value text not null
);

create table if not exists receipts (
  id serial primary key,
  store_id int references stores(id) on delete set null,
  company_name text,
  date date not null default current_date,
  total_amount numeric(8,2) not null,
  photo_url text,
  raw_text text,
  created_at timestamptz not null default now()
);

create table if not exists receipt_items (
  id serial primary key,
  receipt_id int references receipts(id) on delete cascade,
  name text not null,
  quantity text,
  unit_price numeric(8,2),
  total_price numeric(8,2) not null,
  category text not null default 'general',
  is_perishable boolean not null default false,
  expiry_date date,
  consumed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists price_history (
  id serial primary key,
  item_name text not null,
  store_id int references stores(id) on delete set null,
  price numeric(8,2) not null,
  date date not null default current_date
);

create table if not exists energy_contracts (
  id serial primary key,
  service text not null check (service in ('electricity', 'gas')),
  provider text not null default 'Naturgy',
  tariff_name text not null,
  access_toll text,
  energy_price_kwh numeric(8,4) not null,
  power_p1_kw numeric(8,4),
  power_p2_kw numeric(8,4),
  fixed_monthly_price numeric(8,4),
  contract_date date default current_date,
  active boolean not null default true,
  notes text,
  metadata jsonb default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists family_insurances (
  id serial primary key,
  title text not null,
  category text not null check (category in ('hogar', 'coche', 'salud', 'vida', 'decesos', 'otro')),
  provider text not null,
  policy_number text,
  annual_cost numeric(8,2) not null,
  payment_frequency text default 'anual',
  renewal_date date not null,
  active boolean not null default true,
  notes text,
  document_url text,
  created_at timestamptz not null default now()
);

create table if not exists warranties (
  id serial primary key,
  item_name text not null,
  store_name text,
  purchase_date date not null,
  warranty_years int not null default 3,
  price numeric(8,2),
  status text not null default 'vigente',
  notes text,
  document_url text,
  created_at timestamptz not null default now()
);

create table if not exists utility_bills (
  id serial primary key,
  service text not null,
  provider text,
  amount numeric(8,2) not null,
  billing_month text not null,
  issue_date date default current_date,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists recurring_expenses (
  id serial primary key,
  title text not null,
  category text not null default 'Vivienda / Hipoteca',
  provider text,
  amount numeric(8,2) not null,
  frequency text not null default 'mensual',
  start_month text not null,
  end_month text,
  day_of_month int default 1,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists monthly_incomes (
  id serial primary key,
  month text not null, -- 'YYYY-MM'
  source text not null default 'Nómina / Ingreso Principal',
  amount numeric(8,2) not null,
  member_id int references members(id) on delete set null,
  is_recurring boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists savings_accounts (
  id serial primary key,
  slug text not null unique, -- 'joint' | 'savings'
  name text not null,
  balance numeric(10,2) not null default 0,
  goal_amount numeric(10,2),
  updated_at timestamptz not null default now()
);

create table if not exists savings_movements (
  id serial primary key,
  month text not null, -- 'YYYY-MM'
  date date not null default current_date,
  kind text not null, -- 'transfer_to_savings' | 'withdraw_to_joint' | 'direct_deposit' | 'adjustment'
  amount numeric(10,2) not null,
  concept text not null,
  category text not null default 'Ahorro General',
  member_id int references members(id) on delete set null,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists domotic_action_proposals (
  id serial primary key,
  domain text not null check (domain in ('heating','alarm','solar','security','energy')),
  title text not null,
  reason text not null,
  actions_json jsonb not null default '[]'::jsonb,
  risk_level text not null default 'medium' check (risk_level in ('low','medium','high','critical')),
  status text not null default 'pending' check (status in ('pending','approved','rejected','executed','expired','failed')),
  source text not null default 'qwen4_autonomous',
  model_name text,
  expires_at timestamptz not null,
  decided_at timestamptz,
  decided_by text,
  execution_result text,
  telegram_message_id text,
  created_at timestamptz not null default now()
);

-- Migraciones seguras para columnas y tiendas actualizadas
alter table school_menu add column if not exists dinner_recommendation text;
alter table receipts add column if not exists company_name text;
alter table members add column if not exists pin text;
alter table members add column if not exists preferred_tab text default 'resumen';
alter table shopping_items add column if not exists in_cart boolean not null default false;
alter table pantry add column if not exists quantity_level int not null default 100;
alter table school_run_defaults add column if not exists pickup_noon_id int references members(id) on delete set null;
alter table school_run_overrides add column if not exists pickup_noon_id int references members(id) on delete set null;
alter table family_insurances add column if not exists document_url text;
alter table warranties add column if not exists document_url text;
delete from stores where name in ('Eroski', 'BM');

-- Contratos de energía base (Octopus Solar Luz y Naturgy Gas) si la tabla está vacía
insert into energy_contracts (service, provider, tariff_name, access_toll, energy_price_kwh, power_p1_kw, power_p2_kw, fixed_monthly_price, notes, metadata)
select 'electricity', 'Octopus Energy', 'Octopus Solar', '2.0TD', 0.1770, 0.1200, 0.1200, null,
   'Octopus Solar 2.0TD: P1 Punta 0,244 €/kWh · P2 Llano 0,177 €/kWh · P3 Valle 0,146 €/kWh · Excedentes 0,070 €/kWh (Solar Wallet máx. 1.000 kWh/mes). Potencias: P1 5,1 kW / P2 5,1 kW.',
   '{"price_p1": 0.244, "price_p2": 0.177, "price_p3": 0.146, "surplus_price_kwh": 0.07, "contracted_power_p1_kw": 5.1, "contracted_power_p2_kw": 5.1, "solar_wallet_max_kwh": 1000, "peak_kwp": 5.94, "battery_kwh": 8.3, "inverter_model": "GoodWe GW8K-EHA-G20", "battery_model": "GoodWe GW8.3-BAT-D-G20"}'::jsonb
where not exists (select 1 from energy_contracts where service = 'electricity');

insert into energy_contracts (service, provider, tariff_name, access_toll, energy_price_kwh, power_p1_kw, power_p2_kw, fixed_monthly_price, notes, metadata)
select 'gas', 'Naturgy', 'Tarifa Por Uso Gas', 'RL.2', 0.0899, null, null, 9.55,
   'Tarifa fija 24h para calefacción de gas y ACS (peaje RL.2). Optimización térmica adaptada a Salamanca: 20°C día y 17.5°C noche. Ventilación óptima de 13:00 a 15:00.',
   '{"comfort_temp": 20.0, "eco_temp": 17.5, "ventilation_hours": "13:00 - 15:00", "boiler_kw_avg": 9.0}'::jsonb
where not exists (select 1 from energy_contracts where service = 'gas');

insert into savings_accounts (slug, name, balance, goal_amount) values
  ('joint', 'Cuenta Conjunta (Ingresos y Gastos)', 3000.00, null),
  ('savings', 'Cuenta de Ahorros', 500.00, 10000.00)
on conflict (slug) do nothing;

-- Menú escolar Montessori Noviembre 2026 garantizado
insert into school_menu (date, lunch, dinner_recommendation) values
  ('2026-11-02', 'Arroz a la napolitana + Filete de lenguadina a la plancha con ensalada fresca con maíz dulce', 'Verdura Huevos Patatas Fruta'),
  ('2026-11-03', 'Alubias pintas guisadas + Pechuga de pollo al ajillo con patatas dado', 'Verdura Pescado Verdura Lácteos'),
  ('2026-11-04', 'Judías verdes salteadas + Salchichas al horno con ensalada fresca de lechuga con tomate', 'Patatas Carne Pasta Fruta'),
  ('2026-11-05', 'Macarrones con chorizo + Merluza rebozada con limón con ensalada fresca con lechuga y cebolla', 'Verdura Carne Legumbres Fruta'),
  ('2026-11-06', 'Paella de verduras + Jamoncitos de pollo asados con ensalada', 'Verdura Carne Legumbres Fruta'),
  ('2026-11-09', 'Paella mixta + Filetes rusos caseros con parmentier de patata al romero', 'Verdura Pescado Verdura Fruta'),
  ('2026-11-10', 'Lentejas estofadas con verduras + Palometa en salsa con ensalada fresca de lechuga con tomate', 'Verdura Carne Pasta Fruta'),
  ('2026-11-11', 'Crema de verduras (eco.) + Jamoncitos de pollo asados con patatas dado', 'Pasta Pescado Verdura Fruta'),
  ('2026-11-12', 'Patatas a la riojana con chorizo + Huevos revueltos con queso fundido y ensalada fresca', 'Verdura Pescado Arroz Fruta'),
  ('2026-11-13', 'Sopa casera de cocido + Cocido completo con verdura y carne', 'Verdura Huevos Verdura Lácteos'),
  ('2026-11-16', 'Crema de calabacín (eco.) + Macarrones con boloñesa de soja', 'Pasta Carne Verdura Lácteos'),
  ('2026-11-17', 'Alubias estofadas con verduras + Medallón de salmón y calabaza con salsa de tomate', 'Verdura Carne Arroz Fruta'),
  ('2026-11-18', 'Judías verdes con tomate + Tortilla de patatas con ensalada fresca de lechuga con tomate', 'Pasta Carne Legumbres Lácteos'),
  ('2026-11-19', 'Lentejas estofadas con verduras + Delicias de bacalao con ensalada de col', 'Verdura Huevos Pasta Fruta'),
  ('2026-11-20', 'Arroz con salsa de tomate + Pechuga de pollo a la plancha con patatas dado', 'Verdura Pescado Verdura Fruta'),
  ('2026-11-23', 'Crema de zanahoria (eco.) + Merluza rebozada con limón con ensalada fresca con lechuga y zanahoria', 'Verdura Carne Pasta Lácteos'),
  ('2026-11-24', 'Lentejas a la castellana + Tortilla francesa con ensalada fresca con lechuga y cebolla', 'Verdura Carne Patatas Fruta'),
  ('2026-11-25', 'Arroz a la napolitana + Albóndigas veggie a la jardinera con ensalada fresca de lechuga con tomate', 'Verdura Carne Patatas Fruta'),
  ('2026-11-26', 'Sopa casera de cocido + Cocido completo con verdura y carne', 'Verdura Pescado Verdura Fruta'),
  ('2026-11-27', 'Espaguetis con salsa boloñesa + Abadejo al estilo griego con patatas panaderas', 'Verdura Carne Verdura Lácteos'),
  ('2026-11-30', 'Paella de verduras + Jamoncitos de pollo asados al romero con ensalada fresca con maíz dulce', 'Verdura Pescado Legumbres Lácteos')
on conflict (date) do update set lunch=excluded.lunch, dinner_recommendation=excluded.dinner_recommendation;
`;

/**
 * Datos iniciales adaptados a la familia de Kike, Lara, Fabio y Bruno.
 * Supermercados: Mercadona, Carrefour, Lidl, Aldi, E.Leclerc, Farmacia, Otros.
 */
export const SEED_SQL = /* sql */ `
insert into members (id, name, role, color, emoji) values
  (0, 'Ambos', 'adult', '#8b5cf6', '👥')
on conflict (id) do nothing;

insert into members (name, role, birthdate, color, emoji) values
  ('Kike', 'adult', '1991-03-13', '#3b82f6', '👨'),
  ('Lara', 'adult', '1999-06-19', '#ec4899', '👩'),
  ('Fabio', 'child', '2023-09-06', '#f59e0b', '🧒'),
  ('Bruno', 'child', '2025-05-22', '#10b981', '👶')
on conflict do nothing;

insert into stores (name, color, sort) values
  ('Mercadona', '#00a650', 1),
  ('Carrefour', '#0055b8', 2),
  ('Lidl', '#e6a100', 3),
  ('Aldi', '#00205b', 4),
  ('E.Leclerc', '#0066b3', 5),
  ('Farmacia', '#2bb3a3', 6),
  ('Otros', '#64748b', 99)
on conflict (name) do update set color=excluded.color, sort=excluded.sort;

insert into staples (name, emoji, store_id)
select s.name, s.emoji, st.id from (values
  ('Leche', '🥛', 'Mercadona'),
  ('Pan', '🥖', 'Lidl'),
  ('Huevos', '🥚', 'Mercadona'),
  ('Fruta variada', '🍎', 'Carrefour'),
  ('Yogures naturales', '🍶', 'Mercadona'),
  ('Pañales para Bruno', '🧷', 'Mercadona'),
  ('Toallitas húmedas', '🧻', 'Mercadona'),
  ('Papel higiénico', '🧻', 'Lidl'),
  ('Verdura fresca', '🥦', 'Carrefour'),
  ('Pescado fresco', '🐟', 'Carrefour'),
  ('Dalsy / Apiretal', '💊', 'Farmacia'),
  ('Suero fisiológico', '💧', 'Farmacia')
) as s(name, emoji, store_name)
left join stores st on st.name = s.store_name
on conflict (name) do nothing;

insert into school_run_defaults (weekday, dropoff_id, pickup_id) values
  (1, 1, 2), (2, 2, 1), (3, 1, 2), (4, 2, 1), (5, 1, 1)
on conflict do nothing;

insert into settings (key, value) values ('family_name', 'Familia Kike y Lara')
on conflict do nothing;

insert into energy_contracts (service, provider, tariff_name, access_toll, energy_price_kwh, power_p1_kw, power_p2_kw, fixed_monthly_price, notes, metadata) values
  ('electricity', 'Octopus Energy', 'Octopus Solar', '2.0TD', 0.1770, 0.1200, 0.1200, null,
   'Octopus Solar 2.0TD: P1 Punta 0,244 €/kWh · P2 Llano 0,177 €/kWh · P3 Valle 0,146 €/kWh · Excedentes 0,070 €/kWh (Solar Wallet máx. 1.000 kWh/mes). Potencias: P1 5,1 kW / P2 5,1 kW.',
   '{"price_p1": 0.244, "price_p2": 0.177, "price_p3": 0.146, "surplus_price_kwh": 0.07, "contracted_power_p1_kw": 5.1, "contracted_power_p2_kw": 5.1, "solar_wallet_max_kwh": 1000, "peak_kwp": 5.94, "battery_kwh": 8.3, "inverter_model": "GoodWe GW8K-EHA-G20", "battery_model": "GoodWe GW8.3-BAT-D-G20"}'::jsonb),
  ('gas', 'Naturgy', 'Tarifa Por Uso Gas', 'RL.2', 0.0899, null, null, 9.55,
   'Tarifa fija 24h para calefacción de gas y ACS (peaje RL.2). Optimización térmica adaptada a Salamanca: 20°C día y 17.5°C noche. Ventilación óptima de 13:00 a 15:00.',
   '{"comfort_temp": 20.0, "eco_temp": 17.5, "ventilation_hours": "13:00 - 15:00", "boiler_kw_avg": 9.0}'::jsonb)
on conflict do nothing;
`;
