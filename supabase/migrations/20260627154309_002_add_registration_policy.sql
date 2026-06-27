-- Add policy to allow anonymous user registration (INSERT)
-- This is safe because users can only insert, not read others' data

-- Policy for registration - allows anyone to insert (signup)
CREATE POLICY "users_insert_registration" ON users FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

-- Note: Service role bypasses RLS, but we need this policy for anon inserts
-- After registration, users can only see/update their own data via existing policies