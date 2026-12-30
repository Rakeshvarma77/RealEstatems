-- Allow video_walkthrough visit mode alongside in_person and video
ALTER TABLE inquiries
  DROP CONSTRAINT IF EXISTS inquiries_visit_mode_check;

ALTER TABLE inquiries
  ADD CONSTRAINT inquiries_visit_mode_check
  CHECK (visit_mode IN ('in_person', 'video', 'video_walkthrough'));
