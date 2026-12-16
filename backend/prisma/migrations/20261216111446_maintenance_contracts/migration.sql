-- CreateTable
CREATE TABLE `contracts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `tenant_id` INTEGER NOT NULL,
    `type` ENUM('AMC', 'CMC') NOT NULL,
    `contract_no` VARCHAR(64) NOT NULL,
    `provider` VARCHAR(150) NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `pm_visits` INTEGER NOT NULL DEFAULT 4,
    `pm_visits_done` INTEGER NOT NULL DEFAULT 0,
    `value` DECIMAL(12, 2) NULL,
    `scope` VARCHAR(1000) NULL,
    `notes` VARCHAR(500) NULL,
    `alerted_at_days` INTEGER NULL,
    `created_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `contracts_contract_no_key`(`contract_no`),
    INDEX `contracts_tenant_id_idx`(`tenant_id`),
    INDEX `contracts_end_date_idx`(`end_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `contract_robots` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `contract_id` INTEGER NOT NULL,
    `robot_id` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `contract_robots_robot_id_idx`(`robot_id`),
    UNIQUE INDEX `contract_robots_contract_id_robot_id_key`(`contract_id`, `robot_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `contracts` ADD CONSTRAINT `contracts_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `contracts` ADD CONSTRAINT `contracts_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `contract_robots` ADD CONSTRAINT `contract_robots_contract_id_fkey` FOREIGN KEY (`contract_id`) REFERENCES `contracts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `contract_robots` ADD CONSTRAINT `contract_robots_robot_id_fkey` FOREIGN KEY (`robot_id`) REFERENCES `robots`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
