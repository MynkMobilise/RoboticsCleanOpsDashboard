-- CreateTable
CREATE TABLE `maintenance_logs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `robot_id` INTEGER NOT NULL,
    `tenant_id` INTEGER NOT NULL,
    `component` VARCHAR(16) NOT NULL,
    `action` VARCHAR(16) NOT NULL,
    `note` VARCHAR(255) NULL,
    `by_user_id` INTEGER NULL,
    `by_name` VARCHAR(120) NULL,
    `at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `maintenance_logs_robot_id_at_idx`(`robot_id`, `at`),
    INDEX `maintenance_logs_tenant_id_at_idx`(`tenant_id`, `at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `maintenance_logs` ADD CONSTRAINT `maintenance_logs_robot_id_fkey` FOREIGN KEY (`robot_id`) REFERENCES `robots`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `maintenance_logs` ADD CONSTRAINT `maintenance_logs_by_user_id_fkey` FOREIGN KEY (`by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
