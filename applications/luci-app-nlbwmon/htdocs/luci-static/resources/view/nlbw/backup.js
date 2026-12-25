'use strict';
'require view';
'require ui';
'require fs';

return view.extend({
	load: function() {
		return fs.trimmed('/proc/sys/kernel/hostname');
	},

	handleArchiveUpload: function(ev) {
		if (!L.hasViewPermission())
			return Promise.reject(new Error(_('Write permission is required for this action.')));

		const id = Array.from(window.crypto.getRandomValues(new Uint8Array(16)),
			byte => byte.toString(16).padStart(2, '0')).join('');
		return ui.uploadFile(`/tmp/nlbw-restore-${id}.tar.gz`).then(function() {
			// rpcd file.exec kills long-running commands during a restore.
			// The CGI child can finish even if its HTTP reader disconnects.
			return fs.exec_direct('/usr/libexec/nlbwmon-action', [ 'restore', id ], 'text').then(function(res) {
				var json = JSON.parse(res || '{}'),
				    list = L.isObject(json) && json.restored;
				if (!Array.isArray(list) || !list.length)
					throw new Error(_('No completed restore was reported.'));

				ui.showModal(_('Restore complete'), [
					E('p', [ _('The following database files have been restored:') ]),
					E('ul', list.map(function(file) { return E('li', [ file ]) })),
					E('div', { 'class': 'right' }, [
						E('button', { 'click': ui.hideModal }, [ _('Dismiss') ])
					])
				]);
			}).catch(function(err) {
				ui.addNotification(null, E('p', [ _('Restore could not be confirmed. Check accounting before retrying: %s').format(err.message) ]));
			});
		});
	},

	handleArchiveDownload: function(hostname, ev) {
		return fs.exec_direct('/usr/libexec/nlbwmon-action', [ 'backup-sized' ], 'blob').then(async function(response) {
			const header = await response.slice(0, 11).text();
			const blob = response.slice(11, response.size, 'application/gzip');
			if (!/^\d{10}\n$/.test(header) || !blob.size || blob.size !== Number(header))
				throw new Error(_('The database archive is incomplete.'));

			var url = window.URL.createObjectURL(blob),
			    date = new Date(),
			    name = 'nlbwmon-backup-%s-%04d-%02d-%02d.tar.gz'.format(hostname, date.getFullYear(), date.getMonth() + 1, date.getDate()),
			    link = E('a', { 'style': 'display:none', 'href': url, 'download': name });

			document.body.appendChild(link);
			link.click();
			document.body.removeChild(link);
			window.URL.revokeObjectURL(url);
		}).catch(function(err) {
			ui.addNotification(null, E('p', [ _('Failed to download backup archive: %s').format(err.message) ]));
		});
	},

	render: function(hostname) {
		return E([], [
			E('h2', [ _('Netlink Bandwidth Monitor - Backup / Restore') ]),
			E('h5', [ _('Restore Database Backup') ]),
			E('p', [
				E('button', {
					'class': 'cbi-button',
					'disabled': !L.hasViewPermission() ? true : null,
					'click': ui.createHandlerFn(this, 'handleArchiveUpload')
				}, [ _('Restore') ])
			]),
			E('h5', [ _('Download Database Backup') ]),
			E('p', [ _('Backups include saved periods within the configured retention window. Older periods are excluded. The current period must fit the configured database limit.') ]),
			E('p', [
				E('button', {
					'class': 'cbi-button',
					'click': ui.createHandlerFn(this, 'handleArchiveDownload', hostname)
				}, [ _('Generate Backup') ])
			])
		]);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
