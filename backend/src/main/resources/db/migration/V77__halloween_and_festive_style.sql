-- Which of a festive design's styles a user picked, on the whole system and on their profile, e.g.
-- "profile:halloween:lake,system:halloween:road". Kept from year to year; without one they see the design's first style.
ALTER TABLE app_users ADD COLUMN festive_style VARCHAR(200);
