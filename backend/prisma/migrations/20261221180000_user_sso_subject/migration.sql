-- AlterTable
ALTER TABLE `users` ADD COLUMN `sso_subject` VARCHAR(191) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `users_sso_subject_key` ON `users`(`sso_subject`);
