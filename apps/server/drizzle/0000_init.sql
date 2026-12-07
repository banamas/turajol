CREATE TABLE `ai_decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`visit_id` text NOT NULL,
	`from_slot_start` integer,
	`to_slot_start` integer,
	`reason` text NOT NULL,
	`params` text NOT NULL,
	`by` text NOT NULL,
	`expires_at` integer,
	`resolved_at` integer
);
--> statement-breakpoint
CREATE INDEX `ai_decisions_at_idx` ON `ai_decisions` (`at`);--> statement-breakpoint
CREATE INDEX `ai_decisions_visit_idx` ON `ai_decisions` (`visit_id`);--> statement-breakpoint
CREATE TABLE `alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`type` text NOT NULL,
	`severity` text NOT NULL,
	`status` text NOT NULL,
	`visit_id` text,
	`plate` text,
	`material_id` text,
	`supplier_id` text,
	`params` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`ack_by` text,
	`ack_at` integer,
	`resolved_at` integer
);
--> statement-breakpoint
CREATE INDEX `alerts_status_idx` ON `alerts` (`status`,`at`);--> statement-breakpoint
CREATE INDEX `alerts_dedupe_idx` ON `alerts` (`dedupe_key`);--> statement-breakpoint
CREATE TABLE `drivers` (
	`id` text PRIMARY KEY NOT NULL,
	`phone` text NOT NULL,
	`name` text NOT NULL,
	`lang` text DEFAULT 'ru' NOT NULL,
	`rating` real DEFAULT 4.5 NOT NULL,
	`trips` integer DEFAULT 0 NOT NULL,
	`on_time_trips` integer DEFAULT 0 NOT NULL,
	`streak` integer DEFAULT 0 NOT NULL,
	`no_shows_30d` integer DEFAULT 0 NOT NULL,
	`eta_bias` real DEFAULT 0 NOT NULL,
	`eta_bias_n` integer DEFAULT 0 NOT NULL,
	`simulated` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `drivers_phone_uq` ON `drivers` (`phone`);--> statement-breakpoint
CREATE TABLE `integration_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`sent_at` integer
);
--> statement-breakpoint
CREATE INDEX `outbox_status_idx` ON `integration_outbox` (`status`,`at`);--> statement-breakpoint
CREATE TABLE `kv` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `location_pings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`visit_id` text NOT NULL,
	`at` integer NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`speed_kmh` real,
	`accuracy_m` real
);
--> statement-breakpoint
CREATE INDEX `pings_visit_idx` ON `location_pings` (`visit_id`,`at`);--> statement-breakpoint
CREATE TABLE `materials` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name_ru` text NOT NULL,
	`name_kk` text NOT NULL,
	`name_en` text NOT NULL,
	`direction` text NOT NULL,
	`color` text NOT NULL,
	`stock_t` real NOT NULL,
	`capacity_t` real NOT NULL,
	`min_stock_t` real NOT NULL,
	`rate_per_day_t` real NOT NULL,
	`tolerance_pct` real NOT NULL,
	`tolerance_kg` real NOT NULL,
	`price_kzt_per_t` real NOT NULL,
	`point_id` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`driver_id` text NOT NULL,
	`visit_id` text,
	`kind` text NOT NULL,
	`params` text NOT NULL,
	`read` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `notifications_driver_idx` ON `notifications` (`driver_id`,`at`);--> statement-breakpoint
CREATE TABLE `otp_codes` (
	`phone` text PRIMARY KEY NOT NULL,
	`code_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`sent_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `plate_reads` (
	`id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`camera_id` text NOT NULL,
	`gate_id` text NOT NULL,
	`source` text NOT NULL,
	`plate` text NOT NULL,
	`raw` text NOT NULL,
	`confidence` real NOT NULL,
	`matched_visit_id` text,
	`matched_plate` text,
	`distance` real,
	`decision` text NOT NULL,
	`reason` text NOT NULL,
	`latency_ms` real NOT NULL
);
--> statement-breakpoint
CREATE INDEX `plate_reads_at_idx` ON `plate_reads` (`at`);--> statement-breakpoint
CREATE TABLE `points` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`name_ru` text NOT NULL,
	`name_kk` text NOT NULL,
	`name_en` text NOT NULL,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`material_ids` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `routes` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`polyline` text NOT NULL,
	`length_km` real NOT NULL,
	`typical_minutes` real NOT NULL,
	`speed_profile` text NOT NULL,
	`kappa2` real DEFAULT 0.0144 NOT NULL,
	`stop_rate_min_per_km` real DEFAULT 0.1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sms` (
	`id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`direction` text NOT NULL,
	`phone` text NOT NULL,
	`text` text NOT NULL,
	`channel` text NOT NULL,
	`status` text NOT NULL,
	`visit_id` text,
	`attempts` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sms_at_idx` ON `sms` (`at`);--> statement-breakpoint
CREATE INDEX `sms_phone_idx` ON `sms` (`phone`);--> statement-breakpoint
CREATE TABLE `staff_users` (
	`id` text PRIMARY KEY NOT NULL,
	`role` text NOT NULL,
	`name` text NOT NULL,
	`pin_hash` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stock_movements` (
	`id` text PRIMARY KEY NOT NULL,
	`material_id` text NOT NULL,
	`at` integer NOT NULL,
	`delta_t` real NOT NULL,
	`reason` text NOT NULL,
	`visit_id` text
);
--> statement-breakpoint
CREATE INDEX `stock_mov_idx` ON `stock_movements` (`material_id`,`at`);--> statement-breakpoint
CREATE TABLE `supplier_stats` (
	`supplier_id` text NOT NULL,
	`material_id` text NOT NULL,
	`cusum` real DEFAULT 0 NOT NULL,
	`trips` integer DEFAULT 0 NOT NULL,
	`sum_x_since_reset` real DEFAULT 0 NOT NULL,
	`n_since_reset` integer DEFAULT 0 NOT NULL,
	`last_alarm_at` integer,
	PRIMARY KEY(`supplier_id`, `material_id`)
);
--> statement-breakpoint
CREATE TABLE `suppliers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`bin` text NOT NULL,
	`kind` text NOT NULL,
	`material_ids` text NOT NULL,
	`route_id` text,
	`distance_km` real
);
--> statement-breakpoint
CREATE TABLE `vehicles` (
	`plate` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`tare_kg` real NOT NULL,
	`max_payload_kg` real NOT NULL,
	`max_gross_kg` real DEFAULT 40000 NOT NULL,
	`driver_id` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `vehicles_driver_idx` ON `vehicles` (`driver_id`);--> statement-breakpoint
CREATE TABLE `visit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`visit_id` text NOT NULL,
	`at` integer NOT NULL,
	`type` text NOT NULL,
	`actor` text NOT NULL,
	`data` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `visit_events_visit_idx` ON `visit_events` (`visit_id`,`at`);--> statement-breakpoint
CREATE TABLE `visits` (
	`id` text PRIMARY KEY NOT NULL,
	`seq` integer NOT NULL,
	`status` text NOT NULL,
	`direction` text NOT NULL,
	`channel` text NOT NULL,
	`simulated` integer DEFAULT false NOT NULL,
	`plate` text NOT NULL,
	`vehicle_type` text NOT NULL,
	`driver_id` text NOT NULL,
	`material_id` text NOT NULL,
	`supplier_id` text,
	`waybill_id` text,
	`slot_start` integer,
	`slot_end` integer,
	`original_slot_start` integer,
	`priority` real DEFAULT 0 NOT NULL,
	`priority_reasons` text NOT NULL,
	`eta_at` integer,
	`eta_p10_at` integer,
	`eta_p90_at` integer,
	`eta_p_late` real,
	`eta_distance_km` real,
	`eta_speed_kmh` real,
	`eta_lat` real,
	`eta_lon` real,
	`eta_source` text DEFAULT 'none' NOT NULL,
	`eta_traffic` real,
	`eta_stopped` integer DEFAULT false NOT NULL,
	`eta_updated_at` integer,
	`eta_state` text,
	`delay_reported_min` integer,
	`early_report` integer DEFAULT false NOT NULL,
	`breakdown_at` integer,
	`standby` integer DEFAULT false NOT NULL,
	`auto_moves` integer DEFAULT 0 NOT NULL,
	`reweigh_requested_at` integer,
	`hold_reason` text,
	`weighbridge_id` text,
	`point_id` text,
	`call_count` integer DEFAULT 0 NOT NULL,
	`stop_check_at` integer,
	`booked_at` integer NOT NULL,
	`confirmed_at` integer,
	`departed_at` integer,
	`arrived_at` integer,
	`called_at` integer,
	`gate_in_at` integer,
	`weigh1_at` integer,
	`weigh1_kg` real,
	`processing_at` integer,
	`weigh2_at` integer,
	`weigh2_kg` real,
	`net_kg` real,
	`diff_kg` real,
	`diff_pct` real,
	`tolerance_kg` real,
	`verdict` text,
	`gate_out_at` integer,
	`cancelled_at` integer,
	`cancel_reason` text,
	`pass_code` text NOT NULL,
	`reminders_sent` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `visits_status_idx` ON `visits` (`status`);--> statement-breakpoint
CREATE INDEX `visits_slot_idx` ON `visits` (`slot_start`);--> statement-breakpoint
CREATE INDEX `visits_driver_idx` ON `visits` (`driver_id`);--> statement-breakpoint
CREATE INDEX `visits_plate_idx` ON `visits` (`plate`);--> statement-breakpoint
CREATE UNIQUE INDEX `visits_seq_uq` ON `visits` (`seq`);--> statement-breakpoint
CREATE UNIQUE INDEX `visits_pass_uq` ON `visits` (`pass_code`);--> statement-breakpoint
CREATE TABLE `waybills` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`number` text NOT NULL,
	`supplier_id` text NOT NULL,
	`material_id` text NOT NULL,
	`plate` text NOT NULL,
	`driver_id` text,
	`declared_net_kg` real NOT NULL,
	`issued_at` integer NOT NULL,
	`status` text NOT NULL,
	`visit_id` text
);
--> statement-breakpoint
CREATE INDEX `waybills_plate_idx` ON `waybills` (`plate`);--> statement-breakpoint
CREATE TABLE `weighings` (
	`id` text PRIMARY KEY NOT NULL,
	`visit_id` text NOT NULL,
	`scale_id` text NOT NULL,
	`at` integer NOT NULL,
	`kg` real NOT NULL,
	`seq` integer NOT NULL,
	`stable` integer NOT NULL,
	`manual` integer DEFAULT false NOT NULL,
	`operator` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `weighings_visit_idx` ON `weighings` (`visit_id`);