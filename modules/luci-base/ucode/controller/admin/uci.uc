// Copyright 2022 Jo-Philipp Wich <jo@mein.io>
// Licensed to the public under the Apache License 2.0.

import { STATUS_PERMISSION_DENIED, STATUS_UNKNOWN_ERROR } from 'ubus';

let last_ubus_error;

const ubus_error_map = [
	200, 'OK',
	400, 'Invalid command',
	400, 'Invalid argument',
	404, 'Method not found',
	404, 'Not found',
	204, 'No data',
	403, 'Permission denied',
	504, 'Timeout',
	500, 'Not supported',
	500, 'Unknown error',
	503, 'Connection failed',
	500, 'Out of memory',
	400, 'Parse error',
	500, 'System error',
];

function ubus_call(object, method, args) {
	ubus.error(); // clear previous error

	let res = ubus.call(object, method, args);

	last_ubus_error = ubus.error(true);

	return res ?? !last_ubus_error;
}

function ubus_state_to_http(err) {
	let code = ubus_error_map[(err << 1) + 0] ?? 500;
	let msg  = ubus_error_map[(err << 1) + 1] ?? 'Unknown error';

	http.status(code, msg);

	if (code != 204) {
		http.prepare_content('text/plain');
		http.write(msg);
	}
}

function uci_apply(rollback) {
	if (!rollback)
		return ubus_call('uci', 'apply', {
			ubus_rpc_session: ctx.authsession,
			rollback: false
		});

	const timeout = max(int(config?.apply?.rollback) || 90, 90);
	const token = dispatcher.randomid(16);
	if (!token) {
		last_ubus_error = STATUS_UNKNOWN_ERROR;
		return null;
	}

	if (!ubus_call('uci', 'apply', {
		ubus_rpc_session: ctx.authsession,
		apply_id: token,
		timeout,
		rollback: true
	}))
		return null;

	if (!ubus_call('session', 'set', {
		ubus_rpc_session: '00000000000000000000000000000000',
		values: {
			rollback: { token, session: ctx.authsession, timeout: time() + timeout }
		}
	})) {
		last_ubus_error = STATUS_UNKNOWN_ERROR;
		return null;
	}

	return token;
}

function uci_confirm(token, status_only) {
	// Unchecked Apply only needs to know when HTTP is reachable again.
	if (!token && http.formvalue('probe') == '1')
		return http.status(204, 'No Content');

	const data = ubus.call('session', 'get', {
		ubus_rpc_session: '00000000000000000000000000000000',
		keys: [ 'rollback' ]
	})?.values?.rollback;

	if (type(data?.token) != 'string' || type(data?.session) != 'string' ||
	    type(data?.timeout) != 'int')
		return http.status(409, 'Apply outcome unavailable');
	if (token !== data.token)
		return ubus_state_to_http(STATUS_PERMISSION_DENIED);

	const args = { ubus_rpc_session: data.session, apply_id: token };
	if (!status_only && time() < data.timeout && ubus_call('uci', 'confirm', args))
		return ubus_state_to_http(0);

	// A deadline is only the start of rollback. Recovery may need retries,
	// or a previous confirmation may have lost its HTTP response.
	switch (ubus.call('uci', 'apply_status', args)?.status) {
	case 'confirmed':
		return ubus_state_to_http(0);
	case 'rolled_back':
		return http.status(204, 'Rolled back');
	case 'pending':
	case 'rolling_back':
		return http.status(202, 'Apply pending');
	default:
		return http.status(409, 'Apply outcome unavailable');
	}
}


return {
	action_apply_rollback: function() {
		const token = uci_apply(true);

		if (token) {
			http.prepare_content('application/json; charset=UTF-8');
			http.write_json({ token });
		}
		else {
			ubus_state_to_http(last_ubus_error);
		}
	},

	action_apply_unchecked: function() {
		uci_apply(false);
		ubus_state_to_http(last_ubus_error);
	},

	action_confirm: function() {
		uci_confirm(http.formvalue('token'), http.formvalue('status_only') == '1');
	},

	action_revert: function() {
		for (let config in ubus_call('uci', 'changes', { ubus_rpc_session: ctx.authsession })?.changes)
			if (!ubus_call('uci', 'revert', { ubus_rpc_session: ctx.authsession, config }))
				break;

		ubus_state_to_http(last_ubus_error);
	}
};
