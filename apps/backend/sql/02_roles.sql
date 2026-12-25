-- สร้าง role และ database สำหรับ production (รันด้วย psql ในฐานะผู้ดูแลระบบ)
-- ตัวอย่าง:
--   psql "$ADMIN_DATABASE_URL" -v app_password='รหัสจริง' -v db_name=nursing -f db/02_roles.sql
-- ตรวจสอบสิทธิ์ขั้นต่ำ: แอปใช้ role นี้ ไม่ใช่ superuser

\set ON_ERROR_STOP on
SELECT format('CREATE ROLE nursing_app LOGIN PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nursing_app') \gexec
SELECT format('ALTER ROLE nursing_app WITH LOGIN PASSWORD %L', :'app_password') \gexec
SELECT format('CREATE DATABASE %I OWNER nursing_app ENCODING ''UTF8'' TEMPLATE template0', :'db_name')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'db_name') \gexec
SELECT format('ALTER DATABASE %I OWNER TO nursing_app', :'db_name') \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'db_name') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO nursing_app', :'db_name') \gexec
