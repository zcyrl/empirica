-- Empirica seed: teachers + courses (matches the landing page data)
INSERT INTO teachers (id, name, title, bio, subjects) VALUES
  (1, 'Dr. Mohamed Adel', 'Biology & Chemistry · O Level and AS/A Level',
   'A training psychiatrist with 8+ years of teaching experience. Dr. Adel breaks tough topics into clear, memorable steps, with concentrated revision before every exam.',
   'Biology,Chemistry'),
  (2, 'Dr. Eslam Emad', 'Biology · O Level and AS Level', NULL, 'Biology'),
  (3, 'Eng. Omar Adel', 'Physics · O Level', NULL, 'Physics');

INSERT INTO courses (teacher_id, name, subject, level, exam_session, price, description, created_at) VALUES
  (1, 'Chemistry AS Oct/Nov 26', 'Chemistry', 'AS Level', 'Oct/Nov 26', 18000,
   'Complete AS Chemistry course with exam-technique practice, aimed at the Oct/Nov 26 session.', 1768000000000),
  (1, 'Chemistry OL Oct/Nov 26', 'Chemistry', 'O Level', 'Oct/Nov 26', 18000,
   'Full O Level Chemistry syllabus with concentrated revisions, aimed at the Oct/Nov 26 session.', 1768000000001),
  (1, 'IGCSE Biology OL', 'Biology', 'O Level', NULL, 19000,
   'Biology OL course with Dr. Mohamed Adel, with concentrated revisions and crash sessions.', 1768000000002),
  (2, 'Biology AS Oct/Nov 26', 'Biology', 'AS Level', 'Oct/Nov 26', 18000,
   'Complete AS Biology course aimed at the Oct/Nov 26 session.', 1768000000003),
  (2, 'Biology OL Oct/Nov 26', 'Biology', 'O Level', 'Oct/Nov 26', 18000,
   'Full O Level Biology syllabus, aimed at the Oct/Nov 26 session.', 1768000000004),
  (2, 'IAES-Bio AS', 'Biology', 'AS Level', NULL, 0,
   'A free introductory Biology AS course — try it before you enroll.', 1768000000005),
  (3, 'Physics OL Oct/Nov 26', 'Physics', 'O Level', 'Oct/Nov 26', 18000,
   'Full O Level Physics syllabus, aimed at the Oct/Nov 26 session.', 1768000000006);

-- Starter lessons so the flow is testable end to end
INSERT INTO lessons (course_id, title, description, video_url, position, created_at) VALUES
  (1, 'Atomic structure recap', 'Foundation for the AS course.', NULL, 1, 1768000001000),
  (1, 'Chemical bonding', 'Ionic and covalent bonding with exam tips.', NULL, 2, 1768000001001),
  (1, 'Mole calculations', 'Every mole question type, step by step.', NULL, 3, 1768000001002),
  (2, 'States of matter', 'Particles, diffusion and pressure.', NULL, 1, 1768000001003),
  (2, 'Atoms and elements', 'Building the periodic table.', NULL, 2, 1768000001004),
  (3, 'Cell structure', 'Plant and animal cells under the microscope.', NULL, 1, 1768000001005),
  (3, 'Movement in and out of cells', 'Diffusion, osmosis and active transport.', NULL, 2, 1768000001006),
  (4, 'Biological molecules', 'Carbs, proteins, lipids — the AS foundation.', NULL, 1, 1768000001007),
  (5, 'Characteristics of life', 'The seven life processes.', NULL, 1, 1768000001008),
  (5, 'Enzymes', 'How enzymes speed up reactions.', NULL, 2, 1768000001009),
  (6, 'Welcome to Biology AS', 'A free introduction to the course.', NULL, 1, 1768000001010),
  (7, 'Forces and motion', 'Speed, velocity and acceleration.', NULL, 1, 1768000001011);
