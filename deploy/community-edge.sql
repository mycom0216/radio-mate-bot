CREATE TABLE IF NOT EXISTS rm_community_posts (
 id TEXT PRIMARY KEY, room TEXT NOT NULL, nickname TEXT NOT NULL,
 category TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
 created INTEGER NOT NULL, updated INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS rm_community_posts_created ON rm_community_posts(created DESC,id DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS rm_community_posts_room ON rm_community_posts(room,created);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS rm_community_directory (room TEXT PRIMARY KEY, nickname TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS rm_community_rate (room TEXT PRIMARY KEY, bucket INTEGER NOT NULL, n INTEGER NOT NULL);
