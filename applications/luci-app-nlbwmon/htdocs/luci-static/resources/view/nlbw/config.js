'use strict';
'require view';
'require form';
'require uci';
'require fs';
'require validation';
'require tools.widgets as widgets';

function writePeriod(section_id, value) {
	var interval = this.map.lookupOption('_interval', section_id)[0],
	    period = this.map.lookupOption('_period', section_id)[0],
	    date = this.map.lookupOption('_date', section_id)[0],
	    days = this.map.lookupOption('_days', section_id)[0];

	if (period.formvalue(section_id) == 'relative') {
		uci.set('nlbwmon', section_id, 'database_interval', interval.formvalue(section_id));
	}
	else {
		uci.set('nlbwmon', section_id, 'database_interval', '%s/%s'.format(
			date.formvalue(section_id),
			days.formvalue(section_id)
		));
	}
}

function writeNetworks(section_id, value) {
	var oldval = L.toArray(uci.get('nlbwmon', section_id, 'local_network')),
	    subnets = this.map.lookupOption('_subnets', section_id)[0],
	    ifaces = this.map.lookupOption('_ifaces', section_id)[0];

	var newval = [].concat(
		L.toArray(subnets.formvalue(section_id)),
		L.toArray(ifaces.formvalue(section_id))
	);

	if (oldval.length != newval.length || oldval.join(' ') != newval.join(' '))
		uci.set('nlbwmon', section_id, 'local_network', newval);
}

const protocolFile = '/usr/share/nlbwmon/protocols';

function validateProtocols(section_id, value) {
	const seen = new Set();
	const lines = (value || '').split(/\r?\n/);

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i].trim();
		if (!line)
			continue;
		const parts = /^(\d{1,3})[ \t]+(\d{1,5})[ \t]+(.+)$/.exec(line);
		if (!parts || +parts[1] > 255 || +parts[2] > 65535)
			return _('Invalid protocol, port or name on line %d.').format(i + 1);

		const key = `${+parts[1]}:${+parts[2]}`;
		if (seen.has(key))
			return _('Duplicate protocol and port on line %d.').format(i + 1);
		seen.add(key);
	}
	return true;
}

return view.extend({
	load: function() {
		return uci.load('nlbwmon');
	},

	render: function() {
		let m, s, o;

		m = new form.Map('nlbwmon', _('Netlink Bandwidth Monitor - Configuration'),
			_('The Netlink Bandwidth Monitor (nlbwmon) is a lightweight, efficient traffic accounting program keeping track of bandwidth usage per host and protocol.'));

		s = m.section(form.TypedSection, 'nlbwmon');
		s.anonymous = true;
		s.addremove = false;

		s.tab('general', _('General Settings'));
		s.tab('advanced', _('Advanced Settings'));
		s.tab('protocol', _('Protocol Mapping'), _('Protocol mappings to distinguish traffic types per host, one mapping per line. The first value specifies the IP protocol, the second value the port number and the third column is the name of the mapped protocol.'));

		o = s.taboption('general', form.ListValue, '_period', _('Accounting period'),
			_('Choose "Day of month" to restart the accounting period monthly on a specific date, e.g. every 3rd. Choose "Fixed interval" to restart the accounting period exactly every N days, beginning at a given date.'));
		o.cfgvalue = function(section_id) {
			var value = uci.get('nlbwmon', section_id, 'database_interval'),
			    m = /^[0-9]{4}-[0-9]{2}-[0-9]{2}\/[0-9]+$/.test(value);

			return m ? 'absolute' : 'relative';
		};
		o.write = writePeriod;
		o.value('relative', _('Day of month'));
		o.value('absolute', _('Fixed interval'));

		o = s.taboption('general', form.DummyValue, '_warning', _('Warning'));
		o.default = _('Changing the accounting interval type will invalidate existing databases!<br /><strong><a href="%s">Download backup</a></strong>.').format(L.url('admin/services/nlbw/backup'));
		o.rawhtml = true;
		if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}\/[0-9]+$/.test(uci.get_first('nlbwmon', 'nlbwmon', 'database_interval')))
			o.depends('_period', 'relative');
		else
			o.depends('_period', 'absolute');

		o = s.taboption('general', form.Value, '_interval', _('Due date'),
			_('Use 0 for the last day of the month or a negative number to count back from it. For example, -4 means July 27 or February 24 in a non-leap year. Dates outside a shorter month use the nearest day in that month.'));
		o.rmempty = false;
		o.datatype = 'and(integer,range(-30,31))';
		o.cfgvalue = function(section_id) {
			var value = +uci.get('nlbwmon', section_id, 'database_interval');
			return !isNaN(value) ? value.toString() : null;
		};
		o.write = writePeriod;
		o.depends('_period', 'relative');
		o.value('1', _('1 - Restart every 1st of month'));
		o.value('0', _('0 - Restart every last day of month'));
		o.value('-1', _('-1 - Restart on the second to last day of the month'));
		o.value('-7', _('-7 - Restart a week before end of month'));

		o = s.taboption('general', form.Value, '_date', _('Start date'),
			_('Start date of the first accounting period, e.g. begin of ISP contract.'));
		o.rmempty = false;
		o.cfgvalue = function(section_id) {
			var value = uci.get('nlbwmon', section_id, 'database_interval'),
			    m = /^([0-9]{4}-[0-9]{2}-[0-9]{2})\/[0-9]+$/.exec(value);

			return m ? m[1] : null;
		};
		o.validate = function(section_id, value) {
			return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.exec(value) ? true : _('Require a valid date in the form "YYYY-MM-DD"');
		};
		o.write = writePeriod;
		o.depends('_period', 'absolute');

		o = s.taboption('general', form.Value, '_days', _('Interval'),
			_('Length of accounting interval in days.'));
		o.rmempty = false;
		o.datatype = 'and(uinteger,min(1))';
		o.cfgvalue = function(section_id) {
			var value = uci.get('nlbwmon', section_id, 'database_interval'),
			    m = /^[0-9]{4}-[0-9]{2}-[0-9]{2}\/([0-9]+)$/.exec(value);

			return m ? m[1] : null;
		};
		o.write = writePeriod;
		o.depends('_period', 'absolute');

		o = s.taboption('general', widgets.NetworkSelect, '_ifaces', _('Local interfaces'),
			_('Only conntrack streams from or to any of these networks are counted.'));
		o.nocreate = true;
		o.multiple = true;
		o.cfgvalue = function(section_id) {
			return L.toArray(uci.get('nlbwmon', section_id, 'local_network'));
		};
		o.write = writeNetworks;

		o = s.taboption('general', form.DynamicList, '_subnets', _('Local subnets'),
			_('Only conntrack streams from or to any of these subnets are counted.'));
		o.cfgvalue = function(section_id) {
			return L.toArray(uci.get('nlbwmon', section_id, 'local_network')).filter(function(addr) {
				var m = /^([0-9a-fA-F:.]+)(?:\/[0-9a-fA-F:.]+)?$/.exec(addr);
				return m && (validation.parseIPv4(m[1]) || validation.parseIPv6(m[1]));
			});
		};
		o.write = writeNetworks;
		o.datatype = 'ipaddr';


		o = s.taboption('advanced', form.Value, 'database_limit', _('Maximum entries'),
			_('The maximum amount of entries that should be put into the database, setting the limit to 0 will allow databases to grow indefinitely.'));

		o = s.taboption('advanced', form.Flag, 'database_prealloc', _('Preallocate database'),
			_('Whether to preallocate the maximum possible database size in memory. This is mainly useful for memory constrained systems which might not be able to satisfy memory allocation after longer uptime periods.'));
		o.depends({ 'database_limit': '0', '!reverse': 'true' });

		o = s.taboption('advanced', form.Flag, 'database_compress', _('Compress database'),
			_('Whether to gzip compress newly created archive periods. Existing periods keep their encoding. Compression makes accessing old data slightly slower but reduces storage requirements.'));
		o.default = o.enabled;

		o = s.taboption('advanced', form.Value, 'database_generations', _('Stored periods'),
			_('Maximum number of accounting periods to keep, use zero to keep databases forever.'));
		o.datatype = 'and(uinteger,max(2147483647))';

		o = s.taboption('advanced', form.Value, 'commit_interval', _('Commit interval'),
			_('Interval at which the temporary in-memory database is committed to the persistent database directory.'));
		o.value('24h', _('24h - least flash wear at the expense of data loss risk'));
		o.value('12h', _('12h - compromise between risk of data loss and flash wear'));
		o.value('10m', _('10m - frequent commits at the expense of flash wear'));
		o.value('60s', _('60s - commit minutely, useful for non-flash storage'));

		o = s.taboption('advanced', form.Value, 'refresh_interval', _('Refresh interval'),
			_('Interval at which traffic counters of still established connections are refreshed from netlink information.'));
		o.value('30s', _('30s - refresh twice per minute for reasonably current stats'));
		o.value('5m', _('5m - rarely refresh to avoid frequently clearing conntrack counters'));

		o = s.taboption('advanced', form.Value, 'database_directory', _('Database directory'),
			_('Database storage directory. One file per accounting period will be placed into this directory.'));


		const path = uci.get_first('nlbwmon', 'nlbwmon', 'protocol_database');
		if (path && path !== protocolFile && uci.get_first('nlbwmon', 'nlbwmon', 'protocol_mapping') == null) {
			o = s.taboption('protocol', form.DummyValue, '_protocols', _('Custom protocol file'));
			o.default = path;
		}
		else {
			o = s.taboption('protocol', form.TextValue, 'protocol_mapping', _('Protocol mappings'),
				_('Edits take effect on Apply. Existing traffic keeps its recorded protocol and port.'));
			o.rows = 50;
			o.load = function(section_id) {
				const value = uci.get('nlbwmon', section_id, this.option);
				if (value != null)
					return value.trim();
				return fs.read(protocolFile).then(data => data.trim());
			};
			o.validate = validateProtocols;
			o.write = function(section_id, value) {
				// An intentionally empty mapping differs from an absent override.
				uci.set('nlbwmon', section_id, this.option, (value || '').trim().replace(/\r\n/g, '\n') + '\n');
			};
			o.remove = function(section_id) {
				if (this.cfgvalue(section_id))
					this.write(section_id, '');
			};
		}

		return m.render();
	}
});
