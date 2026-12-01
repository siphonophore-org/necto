// necto_pages_bridge.js
// Gives a sandboxed custom page its pageStore and serverFetch helpers. The server writes it into the page's frame, where
// nectoPagesFrame posts each call to the page around it, and into that page, where nectoPagesHost makes the call with
// the viewer's sign-in and posts the answer back.

var NECTO_PAGES_CHANNEL = 'necto-pages';

// nectoPagesFrame
// Defines pageStore and serverFetch in the sandboxed frame. Each call goes to the page around the frame as a message,
// and its promise settles with the answer.
//
// Inputs
// win [Window]: The frame's window.
function nectoPagesFrame(win) {
    var next = 0;
    var waiting = {};

    win.addEventListener('message', function (event) {
        var data = event.data;
        if (event.source !== win.parent || !data || data.channel !== NECTO_PAGES_CHANNEL || !data.reply) return;
        var settle = waiting[data.id];
        if (!settle) return;
        delete waiting[data.id];
        settle(data);
    });

    // ask
    // Posts one call to the page around the frame.
    //
    // Inputs
    // message [object]: The call.
    // transfer [object[]]: Buffers handed over with it.
    //
    // Output
    // [Promise]: Resolves with the answer.
    function ask(message, transfer) {
        return new Promise(function (resolve) {
            next += 1;
            waiting[next] = resolve;
            message.channel = NECTO_PAGES_CHANNEL;
            message.id = next;
            win.parent.postMessage(message, '*', transfer || []);
        });
    }

    // store
    // Calls a store and turns a refusal into an error carrying its status.
    //
    // Inputs
    // action [string]: read, readAll, write, or remove.
    // args [any[]]: The helper's arguments.
    //
    // Output
    // [Promise]: Resolves with what the helper gives.
    function store(action, args) {
        return ask({ kind: 'store', action: action, args: args }).then(function (answer) {
            if (answer.error) {
                var error = new Error('pageStore: ' + answer.status);
                error.status = answer.status;
                throw error;
            }
            return answer.value;
        });
    }

    win.pageStore = {
        read: function (name, id) { return store('read', [name, id]); },
        readAll: function (name) { return store('readAll', [name]); },
        write: function (name, data, opts) { return store('write', [name, data, opts]); },
        remove: function (name, id) { return store('remove', [name, id]); }
    };

    win.serverFetch = function (name, init) {
        var request;
        try {
            request = new win.Request('https://necto.invalid/', init || {});
        } catch (e) {
            return Promise.reject(e);
        }
        return request.arrayBuffer().then(function (body) {
            var headers = [];
            request.headers.forEach(function (value, key) { headers.push([key, value]); });
            var hasBody = body.byteLength > 0;
            return ask({ kind: 'route', name: String(name), method: request.method, headers: headers, body: hasBody ? body : null }, hasBody ? [body] : []);
        }).then(function (answer) {
            if (answer.error) throw new TypeError('serverFetch: the route could not be reached');
            var empty = answer.status === 204 || answer.status === 205 || answer.status === 304 || request.method === 'HEAD';
            return new win.Response(empty ? null : answer.body, { status: answer.status, statusText: answer.statusText || '', headers: answer.headers || [] });
        });
    };
}

// nectoPagesToken
// Finds this server's saved sign-in in the web client's storage, matched by the server's id or by an address on this
// exact origin, so another server's token is never sent here.
//
// Inputs
// win [Window]: The page that holds the frame.
// serverId [string]: This server's id, or empty when it is not known.
//
// Output
// [string|null]: The token, or null when there is none.
function nectoPagesToken(win, serverId) {
    var id = function (value) { return String(value || '').replace(/-/g, '').toLowerCase(); };
    var want = id(serverId);
    var here = String(win.location.origin || '').toLowerCase();
    var servers = [];
    try {
        var raw = win.localStorage.getItem('jellyfin_credentials');
        if (raw) servers = (JSON.parse(raw) || {}).Servers || [];
    } catch (e) {
        servers = [];
    }
    for (var i = 0; i < servers.length; i++) {
        var server = servers[i];
        if (!server || !server.AccessToken) continue;
        if (want && id(server.Id) === want) return server.AccessToken;
        var addresses = [server.ManualAddress, server.LocalAddress, server.RemoteAddress];
        for (var j = 0; j < addresses.length; j++) {
            try {
                if (addresses[j] && new URL(String(addresses[j])).origin.toLowerCase() === here) return server.AccessToken;
            } catch (e) {
                continue;
            }
        }
    }
    return null;
}

// nectoPagesHost
// Answers the calls the page's frame posts, with the viewer's sign-in. It takes messages only from that frame, and
// reaches only the stores the page names and the routes the page has.
//
// Inputs
// win [Window]: The page that holds the frame.
// frame [HTMLIFrameElement]: The page's frame.
// config [object]: { slug, stores, routes } for the page.
function nectoPagesHost(win, frame, config) {
    var root = win.location.pathname.split('/pages/')[0];
    var lower = function (list) { return (list || []).map(function (v) { return String(v).toLowerCase(); }); };
    var stores = lower(config.stores);
    var routes = lower(config.routes);
    var storeBase = root + '/pages/store/';
    var routeBase = root + '/pages/' + encodeURIComponent(config.slug) + '/api/';
    var tokenPromise = null;

    // token
    // Gives this server's saved sign-in, looked up once.
    //
    // Output
    // [Promise]: Resolves with the token or null.
    function token() {
        if (!tokenPromise) {
            tokenPromise = win.fetch(root + '/System/Info/Public')
                .then(function (r) { return r.ok ? r.json() : null; })
                .catch(function () { return null; })
                .then(function (info) { return nectoPagesToken(win, info && info.Id); });
        }
        return tokenPromise;
    }

    // withToken
    // Adds the viewer's sign-in to a set of headers.
    //
    // Inputs
    // headers [Headers]: The headers.
    //
    // Output
    // [Promise]: Resolves with the headers.
    function withToken(headers) {
        return token().then(function (t) {
            if (t) headers.set('Authorization', 'MediaBrowser Token="' + t + '"');
            return headers;
        });
    }

    // storeCall
    // Makes one pageStore call for the frame.
    //
    // Inputs
    // action [string]: read, readAll, write, or remove.
    // args [any[]]: The helper's arguments.
    //
    // Output
    // [Promise]: Resolves with { value } or { error, status }.
    function storeCall(action, args) {
        var name = String(args[0] || '').toLowerCase();
        if (stores.indexOf(name) < 0) return Promise.resolve({ error: true, status: 403 });
        var url = storeBase + encodeURIComponent(name);
        var body;
        if (action === 'read' || action === 'readAll') {
            url += '/read';
            if (action === 'read' && args[1]) url += '?id=' + encodeURIComponent(args[1]);
        } else if (action === 'write') {
            var opts = typeof args[2] === 'string' ? { id: args[2] } : (args[2] || {});
            url += '/write';
            body = { id: opts.id || null, label: opts.label || null, data: args[1] === undefined ? null : args[1] };
        } else if (action === 'remove') {
            url += '/delete';
            body = { id: args[1] };
        } else {
            return Promise.resolve({ error: true, status: 400 });
        }
        var headers = new win.Headers();
        if (body !== undefined) headers.set('Content-Type', 'application/json');
        return withToken(headers).then(function (h) {
            return win.fetch(url, { method: body === undefined ? 'GET' : 'POST', headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
        }).then(function (r) {
            if (!r.ok) return { error: true, status: r.status };
            return (r.status === 204 ? Promise.resolve(null) : r.json()).then(function (json) {
                if (action === 'read' && !args[1]) return { value: (json && json.records) || [] };
                return { value: json };
            });
        }).catch(function () {
            return { error: true, status: 0 };
        });
    }

    // routeCall
    // Makes one serverFetch call for the frame.
    //
    // Inputs
    // data [object]: The call, with name, method, headers, and body.
    //
    // Output
    // [Promise]: Resolves with the answer's status, headers, and body, or { error }.
    function routeCall(data) {
        var name = String(data.name || '');
        if (routes.indexOf(name.toLowerCase()) < 0) {
            return Promise.resolve({ status: 404, statusText: 'Not Found', headers: [], body: null });
        }
        var headers = new win.Headers();
        (data.headers || []).forEach(function (pair) {
            try { headers.append(pair[0], pair[1]); } catch (e) { return; }
        });
        return withToken(headers).then(function (h) {
            return win.fetch(routeBase + encodeURIComponent(name), { method: data.method || 'GET', headers: h, body: data.body || undefined });
        }).then(function (r) {
            return r.arrayBuffer().then(function (body) {
                var pairs = [];
                r.headers.forEach(function (value, key) { pairs.push([key, value]); });
                return { status: r.status, statusText: r.statusText, headers: pairs, body: body };
            });
        }).catch(function () {
            return { error: true };
        });
    }

    win.addEventListener('message', function (event) {
        var data = event.data;
        // Only the page's own frame, on its opaque origin, may call.
        if (!frame.contentWindow || event.source !== frame.contentWindow || event.origin !== 'null') return;
        if (!data || data.channel !== NECTO_PAGES_CHANNEL || data.reply) return;
        var answer = data.kind === 'store' ? storeCall(data.action, Array.isArray(data.args) ? data.args : [])
            : data.kind === 'route' ? routeCall(data)
                : Promise.resolve({ error: true, status: 400 });
        var source = event.source;
        answer.then(function (reply) {
            reply.channel = NECTO_PAGES_CHANNEL;
            reply.reply = true;
            reply.id = data.id;
            source.postMessage(reply, '*', reply.body instanceof ArrayBuffer ? [reply.body] : []);
        });
    });
}
