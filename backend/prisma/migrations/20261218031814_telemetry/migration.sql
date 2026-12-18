-- CreateTable
CREATE TABLE `site_maps` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `site_id` INTEGER NOT NULL,
    `map_key` VARCHAR(64) NOT NULL,
    `building` VARCHAR(80) NOT NULL,
    `building_index` INTEGER NOT NULL DEFAULT 0,
    `floor` VARCHAR(16) NOT NULL,
    `label` VARCHAR(80) NOT NULL,
    `dock_x` DOUBLE NOT NULL,
    `dock_y` DOUBLE NOT NULL,
    `zones` JSON NOT NULL,
    `source` VARCHAR(16) NOT NULL DEFAULT 'simulator',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `site_maps_map_key_key`(`map_key`),
    INDEX `site_maps_site_id_idx`(`site_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `robot_states` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `robot_id` INTEGER NOT NULL,
    `site_id` INTEGER NULL,
    `status` VARCHAR(16) NOT NULL,
    `battery` DOUBLE NOT NULL,
    `map_key` VARCHAR(64) NULL,
    `zone_id` VARCHAR(80) NULL,
    `x` DOUBLE NOT NULL DEFAULT 0,
    `y` DOUBLE NOT NULL DEFAULT 0,
    `progress` DOUBLE NOT NULL DEFAULT 0,
    `slot` INTEGER NOT NULL DEFAULT 0,
    `task_id` INTEGER NULL,
    `fault_id` INTEGER NULL,
    `mode` VARCHAR(40) NULL,
    `firmware` VARCHAR(32) NULL,
    `clean_water` DOUBLE NOT NULL DEFAULT 0,
    `dirty_water` DOUBLE NOT NULL DEFAULT 0,
    `dust` DOUBLE NOT NULL DEFAULT 0,
    `cycles` INTEGER NOT NULL DEFAULT 0,
    `low_stops` INTEGER NOT NULL DEFAULT 0,
    `components` JSON NULL,
    `keenon_states` JSON NULL,
    `sim` JSON NULL,
    `last_seen_at` DATETIME(3) NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `robot_states_robot_id_key`(`robot_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cleaning_tasks` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `robot_id` INTEGER NOT NULL,
    `site_id` INTEGER NULL,
    `external_id` VARCHAR(80) NULL,
    `map_key` VARCHAR(64) NULL,
    `zone_id` VARCHAR(80) NULL,
    `mode` VARCHAR(40) NULL,
    `scheduled_at` DATETIME(3) NOT NULL,
    `duration_min` INTEGER NOT NULL DEFAULT 30,
    `status` VARCHAR(16) NOT NULL,
    `reason` VARCHAR(120) NULL,
    `started_at` DATETIME(3) NULL,
    `ended_at` DATETIME(3) NULL,
    `area_m2` DOUBLE NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `cleaning_tasks_external_id_key`(`external_id`),
    INDEX `cleaning_tasks_robot_id_scheduled_at_idx`(`robot_id`, `scheduled_at`),
    INDEX `cleaning_tasks_scheduled_at_idx`(`scheduled_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `robot_faults` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `robot_id` INTEGER NOT NULL,
    `code` VARCHAR(16) NOT NULL,
    `type` VARCHAR(120) NOT NULL,
    `zone_id` VARCHAR(80) NULL,
    `started_at` DATETIME(3) NOT NULL,
    `duration_min` INTEGER NOT NULL DEFAULT 0,
    `open` BOOLEAN NOT NULL DEFAULT false,
    `resolved_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `robot_faults_robot_id_started_at_idx`(`robot_id`, `started_at`),
    INDEX `robot_faults_started_at_idx`(`started_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `robot_daily_stats` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `robot_id` INTEGER NOT NULL,
    `day` DATE NOT NULL,
    `scheduled` INTEGER NOT NULL DEFAULT 0,
    `completed` INTEGER NOT NULL DEFAULT 0,
    `stopped` INTEGER NOT NULL DEFAULT 0,
    `missed` INTEGER NOT NULL DEFAULT 0,
    `area_m2` DOUBLE NOT NULL DEFAULT 0,
    `run_h` DOUBLE NOT NULL DEFAULT 0,
    `charge_h` DOUBLE NOT NULL DEFAULT 0,
    `fault_h` DOUBLE NOT NULL DEFAULT 0,
    `offline_h` DOUBLE NOT NULL DEFAULT 0,
    `battery_pct` DOUBLE NOT NULL DEFAULT 0,
    `cycles` INTEGER NOT NULL DEFAULT 0,
    `low_stops` INTEGER NOT NULL DEFAULT 0,
    `water_l` DOUBLE NOT NULL DEFAULT 0,
    `disconnects` INTEGER NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `robot_daily_stats_day_idx`(`day`),
    UNIQUE INDEX `robot_daily_stats_robot_id_day_key`(`robot_id`, `day`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `robot_events` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `robot_id` INTEGER NOT NULL,
    `at` DATETIME(3) NOT NULL,
    `message` VARCHAR(255) NOT NULL,

    INDEX `robot_events_robot_id_at_idx`(`robot_id`, `at`),
    INDEX `robot_events_at_idx`(`at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `site_maps` ADD CONSTRAINT `site_maps_site_id_fkey` FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `robot_states` ADD CONSTRAINT `robot_states_robot_id_fkey` FOREIGN KEY (`robot_id`) REFERENCES `robots`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cleaning_tasks` ADD CONSTRAINT `cleaning_tasks_robot_id_fkey` FOREIGN KEY (`robot_id`) REFERENCES `robots`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `robot_faults` ADD CONSTRAINT `robot_faults_robot_id_fkey` FOREIGN KEY (`robot_id`) REFERENCES `robots`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `robot_daily_stats` ADD CONSTRAINT `robot_daily_stats_robot_id_fkey` FOREIGN KEY (`robot_id`) REFERENCES `robots`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `robot_events` ADD CONSTRAINT `robot_events_robot_id_fkey` FOREIGN KEY (`robot_id`) REFERENCES `robots`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
