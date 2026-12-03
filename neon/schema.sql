-- Enable Neon Auth and the Data API before applying this schema.
CREATE TABLE IF NOT EXISTS public.staff (
  user_id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  role text NOT NULL DEFAULT 'admin'
);

CREATE OR REPLACE FUNCTION public.is_spade_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.staff WHERE user_id = auth.user_id())
$$;
REVOKE ALL ON FUNCTION public.is_spade_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_spade_staff() TO anonymous, authenticated;

CREATE TABLE IF NOT EXISTS public.activities (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tajuk text NOT NULL CHECK (char_length(tajuk) <= 200),
  sektor text NOT NULL,
  tempat text NOT NULL CHECK (char_length(tempat) <= 200),
  mula text NOT NULL,
  tamat text NOT NULL,
  tarikh text,
  penerangan text NOT NULL CHECK (char_length(penerangan) <= 5000),
  pic text NOT NULL DEFAULT '',
  likes integer NOT NULL DEFAULT 0,
  timestamp_asal text,
  media jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(media) = 'array' AND jsonb_array_length(media) <= 5),
  documents jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(documents) = 'array' AND jsonb_array_length(documents) <= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz
);
CREATE INDEX IF NOT EXISTS activities_mula_desc_idx ON public.activities (mula DESC);

-- Reserve slots server-side so a staff client cannot request extra attachments.
CREATE TABLE IF NOT EXISTS public.activity_media_uploads (
  activity_id text NOT NULL REFERENCES public.activities(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('image', 'pdf')),
  slot integer NOT NULL CHECK ((kind = 'image' AND slot BETWEEN 1 AND 4) OR (kind = 'pdf' AND slot = 1)),
  object_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (activity_id, kind, slot)
);

CREATE TABLE IF NOT EXISTS public.feedback (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name text NOT NULL CHECK (char_length(name) <= 100),
  text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 2000),
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  tarikh text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Return both public datasets in one Data API request with explicit columns.
CREATE OR REPLACE FUNCTION public.get_spade_public_data()
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT jsonb_build_object(
    'activities', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', id, 'tajuk', tajuk, 'sektor', sektor, 'tempat', tempat,
        'mula', mula, 'tamat', tamat, 'penerangan', penerangan, 'pic', pic,
        'likes', likes, 'media', media, 'documents', documents
      ) ORDER BY mula DESC)
      FROM public.activities
    ), '[]'::jsonb),
    'feedback', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'rating', rating, 'text', text, 'tarikh', tarikh, 'created_at', created_at
      ) ORDER BY created_at DESC)
      FROM public.feedback
    ), '[]'::jsonb)
  )
$$;
REVOKE ALL ON FUNCTION public.get_spade_public_data() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_spade_public_data() TO anonymous, authenticated;

GRANT USAGE ON SCHEMA public TO anonymous, authenticated;
GRANT SELECT ON public.activities, public.feedback TO anonymous, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.activities, public.feedback TO authenticated;
GRANT INSERT ON public.feedback TO anonymous;
GRANT SELECT ON public.staff TO authenticated;
REVOKE ALL ON public.activity_media_uploads FROM anonymous, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.staff FROM anonymous, authenticated;

ALTER TABLE public.activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS activities_public_read ON public.activities;
CREATE POLICY activities_public_read ON public.activities FOR SELECT TO anonymous, authenticated USING (true);
DROP POLICY IF EXISTS activities_staff_insert ON public.activities;
CREATE POLICY activities_staff_insert ON public.activities FOR INSERT TO authenticated WITH CHECK (public.is_spade_staff());
DROP POLICY IF EXISTS activities_staff_update ON public.activities;
CREATE POLICY activities_staff_update ON public.activities FOR UPDATE TO authenticated USING (public.is_spade_staff()) WITH CHECK (public.is_spade_staff());
DROP POLICY IF EXISTS activities_staff_delete ON public.activities;
CREATE POLICY activities_staff_delete ON public.activities FOR DELETE TO authenticated USING (public.is_spade_staff());

DROP POLICY IF EXISTS feedback_public_read ON public.feedback;
CREATE POLICY feedback_public_read ON public.feedback FOR SELECT TO anonymous, authenticated USING (true);
DROP POLICY IF EXISTS feedback_public_insert ON public.feedback;
CREATE POLICY feedback_public_insert ON public.feedback FOR INSERT TO anonymous, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS feedback_staff_update ON public.feedback;
CREATE POLICY feedback_staff_update ON public.feedback FOR UPDATE TO authenticated USING (public.is_spade_staff()) WITH CHECK (public.is_spade_staff());
DROP POLICY IF EXISTS feedback_staff_delete ON public.feedback;
CREATE POLICY feedback_staff_delete ON public.feedback FOR DELETE TO authenticated USING (public.is_spade_staff());

DROP POLICY IF EXISTS staff_own_read ON public.staff;
CREATE POLICY staff_own_read ON public.staff FOR SELECT TO authenticated USING (user_id = auth.user_id());
