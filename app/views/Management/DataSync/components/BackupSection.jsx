import React from 'react';
import { ArrowPathIcon, BoltIcon, CloudArrowUpIcon, ServerStackIcon } from '@heroicons/react/24/outline';
import { Btn, EmptyState, SectionTitle, cx, ui } from '../../../../components/ui';

/** Danh sách bản sao lưu trên máy chủ FTP + sao lưu / khôi phục / kiểm tra kết nối */
const BackupSection = ({
  t,
  ftpBackups,
  isLoadingFtp,
  handleFtpBackup,
  handleFtpRestore,
  handleTestFtpConnection,
  refreshFtpBackups,
}) => {
  return (
    <section aria-labelledby="ftp-backups-title" className="flex flex-col gap-3">
      <SectionTitle
        title={<span id="ftp-backups-title">{t('ui.sync.ftp_list_title', { defaultValue: 'Bản sao lưu trên máy chủ FTP' })}</span>}
        description={t('ui.sync.ftp_list_desc', {
          count: ftpBackups.length,
          defaultValue: '{{count}} bản sao lưu. Khôi phục sẽ ghi đè dữ liệu hiện tại và khởi động lại phần mềm.',
        })}
        actions={
          <>
            <Btn size="sm" icon={BoltIcon} onClick={handleTestFtpConnection} disabled={isLoadingFtp}>
              {t('data_sync.test_connection')}
            </Btn>
            <Btn size="sm" icon={ArrowPathIcon} onClick={refreshFtpBackups} disabled={isLoadingFtp}>
              {t('data_sync.refresh_list')}
            </Btn>
            <Btn size="sm" icon={CloudArrowUpIcon} onClick={handleFtpBackup} loading={isLoadingFtp}>
              {t('ui.sync.ftp_backup', { defaultValue: 'Sao lưu lên FTP' })}
            </Btn>
          </>
        }
      />

      {ftpBackups.length > 0 ? (
        <div className={ui.tableWrap}>
          <table className={cx(ui.table, 'min-w-[560px]')}>
            <thead>
              <tr>
                <th scope="col" className={ui.th}>{t('ui.sync.col_backup', { defaultValue: 'Bản sao lưu' })}</th>
                <th scope="col" className={ui.th}>{t('ui.sync.col_size', { defaultValue: 'Dung lượng' })}</th>
                <th scope="col" className={cx(ui.th, 'text-right')}>{t('connection.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {ftpBackups.map((file) => (
                <tr key={file.id} className={ui.tr}>
                  <td className={ui.td}>
                    <div className={cx('font-semibold', ui.text)}>
                      {t('data_sync.backup_display_name')} – {new Date(file.createdTime).toLocaleString()}
                    </div>
                    <div className={cx('max-w-[360px] truncate font-mono text-xs', ui.muted)} title={file.name}>
                      {file.name}
                    </div>
                  </td>
                  <td className={cx(ui.td, 'tabular-nums')}>{(file.size / (1024 * 1024)).toFixed(2)} MB</td>
                  <td className={cx(ui.td, 'text-right')}>
                    <Btn size="sm" variant="danger-outline" onClick={() => handleFtpRestore(file.id)} disabled={isLoadingFtp}>
                      {t('data_sync.restore_action')}
                    </Btn>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={ui.card}>
          <EmptyState icon={ServerStackIcon} title={t('data_sync.no_backups_found')} />
        </div>
      )}
    </section>
  );
};

export default BackupSection;
