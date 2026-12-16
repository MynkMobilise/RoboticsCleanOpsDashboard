-- CreateTable
CREATE TABLE `sites` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `tenant_id` INTEGER NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `code` VARCHAR(32) NULL,
    `address` VARCHAR(255) NULL,
    `city` VARCHAR(100) NULL,
    `floors` INTEGER NULL,
    `contact_name` VARCHAR(120) NULL,
    `contact_phone` VARCHAR(20) NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `created_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sites_tenant_id_name_key`(`tenant_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `robots` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `serial_no` VARCHAR(64) NOT NULL,
    `name` VARCHAR(120) NULL,
    `manufacturer` VARCHAR(60) NOT NULL DEFAULT 'Keenon',
    `model` VARCHAR(60) NOT NULL DEFAULT 'KLEENBOT C40',
    `keenon_device_id` VARCHAR(64) NULL,
    `purchase_date` DATE NULL,
    `warranty_until` DATE NULL,
    `notes` VARCHAR(500) NULL,
    `status` ENUM('ACTIVE', 'MAINTENANCE', 'RETIRED') NOT NULL DEFAULT 'ACTIVE',
    `tenant_id` INTEGER NULL,
    `site_id` INTEGER NULL,
    `assigned_at` DATETIME(3) NULL,
    `created_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `robots_serial_no_key`(`serial_no`),
    UNIQUE INDEX `robots_keenon_device_id_key`(`keenon_device_id`),
    INDEX `robots_tenant_id_idx`(`tenant_id`),
    INDEX `robots_site_id_idx`(`site_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `robot_assignments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `robot_id` INTEGER NOT NULL,
    `action` ENUM('ASSIGNED_TENANT', 'UNASSIGNED_TENANT', 'MAPPED_SITE', 'UNMAPPED_SITE') NOT NULL,
    `tenant_id` INTEGER NULL,
    `site_id` INTEGER NULL,
    `by_user_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `robot_assignments_robot_id_idx`(`robot_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sites` ADD CONSTRAINT `sites_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sites` ADD CONSTRAINT `sites_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `robots` ADD CONSTRAINT `robots_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `robots` ADD CONSTRAINT `robots_site_id_fkey` FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `robots` ADD CONSTRAINT `robots_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `robot_assignments` ADD CONSTRAINT `robot_assignments_robot_id_fkey` FOREIGN KEY (`robot_id`) REFERENCES `robots`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `robot_assignments` ADD CONSTRAINT `robot_assignments_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `robot_assignments` ADD CONSTRAINT `robot_assignments_site_id_fkey` FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `robot_assignments` ADD CONSTRAINT `robot_assignments_by_user_id_fkey` FOREIGN KEY (`by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
