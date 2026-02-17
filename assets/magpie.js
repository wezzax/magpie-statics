/* magpie.js */
(function (w) {
    const CFG = {
        endpoint: 'https://www.magpiejs.com/api/event',
        flushInterval: 3000,
        campaignParams: [] // array de nombres de query‑param a capturar
    };

    let websiteId;
    let debug = false;
    const queue = [];
    const visitorId =
        localStorage.getItem('magpie_vid') ||
        (crypto.randomUUID && crypto.randomUUID()) ||
        (Math.random().toString(36).slice(2) + Date.now());

    localStorage.setItem('magpie_vid', visitorId);

    const initialReferrer = (() => {
        try {
            const ref = document.referrer;
            if (!ref) return null;
            const r = new URL(ref);
            // Devuelve el referrer solo si no es del mismo host.
            return r.host !== location.host ? ref : null;
        } catch (_) {
            return null;
        }
    })();

    let firstEventProcessed = false;

    /* Helpers */
    function extractCampaignParams(url) {
        if (!CFG.campaignParams.length) return {};
        const out = {};
        let u;
        try { u = new URL(url); } catch { return out; }

        CFG.campaignParams.forEach(p => {
            if (typeof p === 'string') {
                const v = u.searchParams.get(p);
                if (v !== null) out[p] = v;
            } else if (p && typeof p === 'object') {
                const { name, eventName = name } = p;
                const v = u.searchParams.get(name);
                if (v !== null) out[eventName] = v;
            }
        });
        return out;
    }


    function detectDevice(ua = navigator.userAgent) {
        if (/SmartTV|Tizen|NetCast|AppleTV|HbbTV|TV/i.test(ua)) return 'tv';
        if (/Tablet|iPad|Nexus 7|Nexus 10|SM-T|KFAPWI|Android(?!.*Mobile)/i.test(ua)) return 'tablet';
        if (/Mobi|Android.*Mobile|iPhone|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return 'mobile';
        return 'desktop';
    }

    function baseEventFields() {
        const base = {
            url: location.pathname + location.search,
            screen: `${screen.width}x${screen.height}`,
            device: detectDevice()
        };
        return Object.assign(base, extractCampaignParams(location.href));
    }

    function event(name, data = {}) {
        const eventData = Object.assign(baseEventFields(), data);

        if (!firstEventProcessed && initialReferrer) {
            eventData.referrer = initialReferrer;
        }

        queue.push({
            website_id: websiteId || location.host,
            visitor_id: visitorId,
            ts: Date.now(),
            event_name: name,
            event_data: eventData
        });

        firstEventProcessed = true;

        debug && console.log('[Magpie] queued', name, eventData);
    }

    function flush() {
        if (!queue.length) return;
        const batch = queue.splice(0);
        const payload = JSON.stringify({events: batch}); // ← cadena JSON final

        let ok = false;
        try {
            const blob = new Blob([payload], {type: 'application/json'});
            ok = navigator.sendBeacon?.(CFG.endpoint, blob) === true;
        } catch (_) {
            ok = false;
        }

        if (!ok) {
            fetch(CFG.endpoint, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: payload,
                keepalive: true
            });
        }

        debug && console.log('[Magpie] flushed', batch.length);
    }

    let isAutoTrackingEnabled = false;
    let trackedEventKey = '';
    const attributePrefix = 'data-mp-';

    const formatToCamelCase = (input) => {
        return input.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    };

    const extractDataAttributes = (target) => {
        const data = {};
        for (const attr of target.attributes) {
            const isMpDataAttr = attr.name.startsWith(attributePrefix);
            if (isMpDataAttr && attr.name !== trackedEventKey) {
                const key = formatToCamelCase(
                    attr.name.slice(attributePrefix.length)
                );
                data[key] = attr.value;
            }
        }
        return data;
    };

    const handleTrackedClickEvent = (ev) => {
        const target = ev.target.closest(`[${trackedEventKey}]`);
        if (!target) return;

        const trackedEventName =
            target.getAttribute(trackedEventKey) || 'click';

        const data = extractDataAttributes(target);
        debug && console.log('[Magpie] auto-event detected', ev.type, trackedEventName, data);

        event(trackedEventName, data);
    };

    function trackClickEvents(eventActionName = 'event') {
        trackedEventKey = attributePrefix + eventActionName;

        if (isAutoTrackingEnabled) {
            debug && console.log('[Magpie] click handler already attached, skipping');
            return;
        }

        isAutoTrackingEnabled = true;
        ['mousedown', 'touchstart'].forEach((eventType) => {
            document.addEventListener(eventType, handleTrackedClickEvent, {
                passive: true,
            });
        });
        debug && console.log('[Magpie] click handler attached for:', trackedEventKey);
    }

    /* API pública */
    w.Magpie = {
        init({
            websiteId: id = null,
            debug: dbg = false,
            campaignParams = [],
            autoTrackClicks = false,
        } = {}) {
            websiteId = id || location.host;
            debug = dbg;
            if (autoTrackClicks) trackClickEvents();
            CFG.campaignParams = campaignParams;
            setInterval(flush, CFG.flushInterval);
            w.addEventListener('beforeunload', flush);
        },
        event,
        enableAutoClickTracking() {
            trackClickEvents();
        },
        disableAutoClickTracking() {
            ['mousedown', 'touchstart'].forEach((eventType) => {
                document.removeEventListener(eventType, handleTrackedClickEvent, {
                    passive: true,
                });
            });
            isAutoTrackingEnabled = false;
        },
    };
})(window);
