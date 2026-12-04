# -*- coding: utf-8 -*-
"""
Envía a la app principal (Vercel) la copia de clientes de A2 para el módulo de leads.

Corre en el servidor de A2 junto a sincronizar_app.py y SOLO LEE A2.
Manda: clientes con compra (con LTV), resumen de ventas mes x cliente x vendedor,
vendedores e indicadores (llenado de fichas, a quién se facturó, clientes nuevos,
retención y cohortes). Todo comprimido (gzip + base64) a POST /api/leads-sync,
con el mismo token que /api/a2-sync (A2_SYNC_TOKEN).

Uso desde sincronizar_app.py, con la función que ya consulta A2:

    from enviar_leads import enviar_leads_si_toca
    enviar_leads_si_toca(consultar, url_app, token, log=log)

donde consultar(sql) devuelve (columnas, filas) o {"columnas": [...], "filas": [...]}.
Por defecto envía cada 2 horas entre las 7:00 y las 21:00 (hora de la computadora).
Las consultas son las mismas que usa la app de leads (generadas desde leads/app.html).
"""
import base64, datetime as _dt, decimal, gzip, json, os, time, urllib.request

SQL_CLIENTES = "WITH c AS (SELECT TRIM(FC_CODIGO) k, max(TRIM(FC_DESCRIPCION)) nom, max(regexp_replace(coalesce(FC_TELEFONO,''),'[^0-9]','','g')) tel, max(CASE WHEN FC_FECHANACIMIENTO BETWEEN DATE '2020-01-01' AND current_date THEN FC_FECHANACIMIENTO END) reg FROM Sclientes GROUP BY 1), td AS (SELECT tel, count(*) n FROM c WHERE length(tel)>=8 GROUP BY 1), h AS (SELECT FTI_AUTOINCREMENT id, TRIM(FTI_RESPONSABLE) cli, CASE WHEN FTI_TIPO=12 THEN -1 ELSE 1 END s, FTI_TIPO t, FTI_FECHAEMISION::DATE f, coalesce(FTI_DESCUENTO1MONTO,0) dsc, TRIM(FTI_VENDEDORASIGNADO) vend FROM SOperacionInv WHERE FTI_STATUS=1 AND FTI_TIPO IN (11,12) AND TRIM(FTI_RESPONSABLE) NOT IN ('00001','19721','18150','08019024589432','00229','00230','00265','01096','18436','00011')), l AS (SELECT d.FDI_OPERACION_AUTOINCREMENT id, TRIM(d.FDI_CODIGO) cod, d.FDI_CANTIDAD q, d.FDI_PRECIOCONDESCUENTO p, coalesce(d.FDI_COSTO,0) costo, sum(d.FDI_CANTIDAD*d.FDI_PRECIOCONDESCUENTO) OVER (PARTITION BY d.FDI_OPERACION_AUTOINCREMENT) bruto FROM SDetalleVenta d WHERE d.FDI_TIPOOPERACION IN (11,12)), i AS (SELECT TRIM(a.FI_CODIGO) cod, max(TRIM(a.FI_DESCRIPCION)) descr, max(TRIM(a.FI_CATEGORIA)) cat, max(TRIM(g.FD_DESCRIPCION)) catn FROM Sinventario a LEFT JOIN Scategoria g ON TRIM(g.FD_CODIGO)=TRIM(a.FI_CATEGORIA) GROUP BY 1), x AS (SELECT h.*, l.q, l.p, l.costo, coalesce(i.descr,l.cod) descr, i.catn, (l.q*l.p - CASE WHEN l.bruto<>0 THEN h.dsc*(l.q*l.p)/l.bruto ELSE 0 END) v, CASE WHEN l.cod IN ('COMISIONES','REPARACIONES') OR i.cat='00007' THEN 'S' WHEN i.cat='00008' THEN 'P' WHEN l.cod LIKE 'SIM%' OR i.cat IN ('00042','00009','00025') THEN 'C' WHEN i.cat IN ('00001','00002','00003','00004','00016','00021','00024','00030','00032','00033','00034','00035','00037','00041','00043','00022','00036','00005','00027','00031') AND l.p>=300 THEN 'E' ELSE 'A' END g FROM h JOIN l USING(id) LEFT JOIN i ON i.cod=l.cod), a AS (SELECT cli, count(DISTINCT CASE WHEN t=11 THEN id END) nf, min(CASE WHEN t=11 THEN f END) pri, max(CASE WHEN t=11 THEN f END) ult, round(sum(s*v)) venta, round(sum(s*(v-q*costo))) ltv, round(sum(CASE WHEN f>=current_date - INTERVAL 12 MONTH THEN s*v ELSE 0 END)) venta12, round(sum(CASE WHEN g='E' THEN s*q ELSE 0 END)) eq, max(CASE WHEN g='E' AND t=11 THEN f END) eqult, arg_max(descr, f) FILTER (WHERE g='E' AND t=11) eqdesc, round(arg_max(p, f) FILTER (WHERE g='E' AND t=11)) eqprecio, arg_max(catn, f) FILTER (WHERE g='E' AND t=11) eqcat, round(sum(CASE WHEN g='A' THEN s*q ELSE 0 END)) acc, max(CASE WHEN g='A' AND t=11 THEN f END) accult, arg_max(vend, f) FILTER (WHERE t=11) vend, array_to_string(list_sort(list(DISTINCT catn) FILTER (WHERE catn IS NOT NULL AND t=11 AND g IN ('E','A'))),'|') cats FROM x GROUP BY 1) SELECT a.cli, c.nom, c.tel, strftime(c.reg,'%Y-%m-%d') reg, a.nf, strftime(a.pri,'%Y-%m-%d') pri, strftime(a.ult,'%Y-%m-%d') ult, a.venta, a.ltv, a.venta12, a.eq, strftime(a.eqult,'%Y-%m-%d') eqult, a.eqdesc, a.eqprecio, a.eqcat, a.acc, strftime(a.accult,'%Y-%m-%d') accult, a.vend, a.cats, coalesce(td.n,0) teldup FROM a JOIN c ON c.k=a.cli LEFT JOIN td ON td.tel=c.tel WHERE a.nf>0 AND upper(c.nom) NOT LIKE '%CONSUMIDOR%' ORDER BY a.cli"

SQL_HECHOS = "WITH c AS (SELECT TRIM(FC_CODIGO) k, max(TRIM(FC_DESCRIPCION)) nom FROM Sclientes GROUP BY 1), h AS (SELECT FTI_AUTOINCREMENT id, TRIM(FTI_RESPONSABLE) cli, CASE WHEN FTI_TIPO=12 THEN -1 ELSE 1 END s, FTI_TIPO t, strftime(FTI_FECHAEMISION::DATE,'%Y-%m') ym, coalesce(FTI_DESCUENTO1MONTO,0) dsc, TRIM(coalesce(FTI_VENDEDORASIGNADO,'')) vend FROM SOperacionInv WHERE FTI_STATUS=1 AND FTI_TIPO IN (11,12)), l AS (SELECT d.FDI_OPERACION_AUTOINCREMENT id, TRIM(d.FDI_CODIGO) cod, d.FDI_CANTIDAD q, d.FDI_PRECIOCONDESCUENTO p, coalesce(d.FDI_COSTO,0) costo, sum(d.FDI_CANTIDAD*d.FDI_PRECIOCONDESCUENTO) OVER (PARTITION BY d.FDI_OPERACION_AUTOINCREMENT) bruto FROM SDetalleVenta d WHERE d.FDI_TIPOOPERACION IN (11,12)), i AS (SELECT TRIM(a.FI_CODIGO) cod, max(TRIM(a.FI_DESCRIPCION)) descr, max(TRIM(a.FI_CATEGORIA)) cat, max(TRIM(g.FD_DESCRIPCION)) catn FROM Sinventario a LEFT JOIN Scategoria g ON TRIM(g.FD_CODIGO)=TRIM(a.FI_CATEGORIA) GROUP BY 1), x AS (SELECT h.*, l.q, l.costo, (l.q*l.p - CASE WHEN l.bruto<>0 THEN h.dsc*(l.q*l.p)/l.bruto ELSE 0 END) v, CASE WHEN l.cod IN ('COMISIONES','REPARACIONES') OR i.cat='00007' THEN 'S' WHEN i.cat='00008' THEN 'P' WHEN l.cod LIKE 'SIM%' OR i.cat IN ('00042','00009','00025') THEN 'C' WHEN i.cat IN ('00001','00002','00003','00004','00016','00021','00024','00030','00032','00033','00034','00035','00037','00041','00043','00022','00036','00005','00027','00031') AND l.p>=300 THEN 'E' ELSE 'A' END g FROM h JOIN l USING(id) LEFT JOIN i ON i.cod=l.cod), y AS (SELECT ym, cli, vend, count(DISTINCT CASE WHEN t=11 THEN id END) f, round(sum(s*v)) v, round(sum(s*(v-q*costo))) m, round(sum(CASE WHEN g='E' THEN s*v ELSE 0 END)) ve, round(sum(CASE WHEN g='E' THEN s*q ELSE 0 END)) ue, round(sum(CASE WHEN g='A' THEN s*v ELSE 0 END)) va, round(sum(CASE WHEN g='A' THEN s*q ELSE 0 END)) ua FROM x GROUP BY 1,2,3) SELECT y.ym, y.cli, y.vend, CASE WHEN y.cli IN ('19721','18150','08019024589432') THEN 'fin' WHEN y.cli IN ('00229','00230','00265','01096','18436','00011') THEN 'ope' WHEN y.cli='00001' OR c.nom IS NULL OR upper(c.nom) LIKE '%CONSUMIDOR%' THEN 'gen' ELSE 'real' END tp, y.f, y.v, y.m, y.ve, y.ue, y.va, y.ua, CASE WHEN y.cli IN ('19721','18150','08019024589432','00229','00230','00265','01096','18436','00011') OR y.cli='00001' OR c.nom IS NULL OR upper(c.nom) LIKE '%CONSUMIDOR%' THEN c.nom END nm FROM y LEFT JOIN c ON c.k=y.cli ORDER BY y.ym, y.cli, y.vend"

SQL_VEND = "SELECT TRIM(FV_CODIGO) k, TRIM(FV_DESCRIPCION) n, FV_STATUS a FROM Svendedores"

SQL_LLENADO = "SELECT count(*) total, sum(CASE WHEN length(trim(coalesce(FC_TELEFONO,'')))>0 THEN 1 ELSE 0 END) con_tel, sum(CASE WHEN regexp_replace(coalesce(FC_TELEFONO,''),'[^0-9]','','g') ~ '^(504)?[3789][0-9]{7}$' THEN 1 ELSE 0 END) tel_movil, count(DISTINCT CASE WHEN regexp_replace(coalesce(FC_TELEFONO,''),'[^0-9]','','g') ~ '^(504)?[3789][0-9]{7}$' THEN regexp_replace(FC_TELEFONO,'[^0-9]','','g') END) tel_unicos, sum(CASE WHEN FC_EMAIL LIKE '%@%' THEN 1 ELSE 0 END) con_email, sum(CASE WHEN length(regexp_replace(coalesce(FC_RIF,'')||coalesce(FC_NIT,''),'[^0-9]','','g'))>=13 THEN 1 ELSE 0 END) con_id, sum(CASE WHEN FC_FECHANACIMIENTO BETWEEN DATE '2020-01-01' AND current_date THEN 1 ELSE 0 END) con_fecha, sum(CASE WHEN length(trim(coalesce(FC_VENDEDOR,'')))>0 THEN 1 ELSE 0 END) con_vend FROM Sclientes"

SQL_MEZCLA = "WITH c AS (SELECT TRIM(FC_CODIGO) k, max(FC_DESCRIPCION) nom FROM Sclientes GROUP BY 1), h AS (SELECT FTI_AUTOINCREMENT id, TRIM(FTI_RESPONSABLE) cli, CASE WHEN FTI_TIPO=12 THEN -1 ELSE 1 END s, FTI_TIPO t, coalesce(FTI_DESCUENTO1MONTO,0) dsc FROM SOperacionInv WHERE FTI_STATUS=1 AND FTI_TIPO IN (11,12) AND FTI_FECHAEMISION::DATE>=current_date - INTERVAL 12 MONTH), l AS (SELECT d.FDI_OPERACION_AUTOINCREMENT id, TRIM(d.FDI_CODIGO) cod, d.FDI_CANTIDAD q, d.FDI_PRECIOCONDESCUENTO p, coalesce(d.FDI_COSTO,0) costo, sum(d.FDI_CANTIDAD*d.FDI_PRECIOCONDESCUENTO) OVER (PARTITION BY d.FDI_OPERACION_AUTOINCREMENT) bruto FROM SDetalleVenta d WHERE d.FDI_TIPOOPERACION IN (11,12)), i AS (SELECT TRIM(a.FI_CODIGO) cod, max(TRIM(a.FI_DESCRIPCION)) descr, max(TRIM(a.FI_CATEGORIA)) cat, max(TRIM(g.FD_DESCRIPCION)) catn FROM Sinventario a LEFT JOIN Scategoria g ON TRIM(g.FD_CODIGO)=TRIM(a.FI_CATEGORIA) GROUP BY 1), x AS (SELECT h.*, l.q, (l.q*l.p - CASE WHEN l.bruto<>0 THEN h.dsc*(l.q*l.p)/l.bruto ELSE 0 END) v, CASE WHEN l.cod IN ('COMISIONES','REPARACIONES') OR i.cat='00007' THEN 'S' WHEN i.cat='00008' THEN 'P' WHEN l.cod LIKE 'SIM%' OR i.cat IN ('00042','00009','00025') THEN 'C' WHEN i.cat IN ('00001','00002','00003','00004','00016','00021','00024','00030','00032','00033','00034','00035','00037','00041','00043','00022','00036','00005','00027','00031') AND l.p>=300 THEN 'E' ELSE 'A' END g, CASE WHEN h.cli IN ('19721','18150','08019024589432') THEN 'fin' WHEN h.cli IN ('00229','00230','00265','01096','18436','00011') THEN 'ope' WHEN h.cli='00001' OR c.nom IS NULL OR upper(c.nom) LIKE '%CONSUMIDOR%' THEN 'gen' ELSE 'real' END tipo FROM h JOIN l USING(id) LEFT JOIN c ON c.k=h.cli LEFT JOIN i ON i.cod=l.cod) SELECT tipo, count(DISTINCT CASE WHEN t=11 THEN id END) facturas, round(sum(CASE WHEN g NOT IN ('P','S') THEN s*v ELSE 0 END)) venta, round(sum(CASE WHEN g='E' THEN s*q ELSE 0 END)) equipos, round(sum(CASE WHEN g='A' THEN s*v ELSE 0 END)) accesorios FROM x GROUP BY 1"

SQL_NUEVOS = "WITH f AS (SELECT TRIM(FTI_RESPONSABLE) cli, MIN(FTI_FECHAEMISION::DATE) primera FROM SOperacionInv WHERE FTI_STATUS=1 AND FTI_TIPO=11 AND TRIM(FTI_RESPONSABLE) NOT IN ('00001','19721','18150','08019024589432','00229','00230','00265','01096','18436','00011') AND upper(TRIM(FTI_RESPONSABLE)) NOT LIKE '%CONSUMIDOR%' GROUP BY 1) SELECT strftime(primera,'%Y') anio, count(*) clientes_nuevos FROM f WHERE primera >= DATE '2023-01-01' GROUP BY 1 ORDER BY 1"

SQL_RET = "WITH c AS (SELECT TRIM(FC_CODIGO) k, max(FC_DESCRIPCION) nom FROM Sclientes GROUP BY 1), h AS (SELECT o.FTI_AUTOINCREMENT id, TRIM(o.FTI_RESPONSABLE) cli, CASE WHEN o.FTI_TIPO=12 THEN -1 ELSE 1 END s, o.FTI_TIPO t, o.FTI_FECHAEMISION::DATE f, coalesce(o.FTI_DESCUENTO1MONTO,0) dsc FROM SOperacionInv o JOIN c ON c.k=TRIM(o.FTI_RESPONSABLE) WHERE o.FTI_STATUS=1 AND o.FTI_TIPO IN (11,12) AND TRIM(o.FTI_RESPONSABLE) NOT IN ('00001','19721','18150','08019024589432','00229','00230','00265','01096','18436','00011') AND upper(c.nom) NOT LIKE '%CONSUMIDOR%'), pr AS (SELECT cli, min(f) pri FROM h WHERE t=11 GROUP BY 1), a AS (SELECT DISTINCT cli, CAST(floor(date_diff('day', f, current_date)/365.25) AS INT) k FROM h WHERE t=11), per AS (SELECT a.k, a.cli, CASE WHEN CAST(floor(date_diff('day', pr.pri, current_date)/365.25) AS INT)=a.k THEN 'nuevo' WHEN EXISTS (SELECT 1 FROM a a2 WHERE a2.cli=a.cli AND a2.k=a.k+1) THEN 'retenido' ELSE 'reactivado' END tipo FROM a JOIN pr USING(cli)) SELECT k, strftime(current_date - INTERVAL (k+1) YEAR + INTERVAL 1 DAY,'%Y-%m-%d') desde, strftime(current_date - INTERVAL (k) YEAR,'%Y-%m-%d') hasta, count(*) activos, sum(CASE WHEN tipo='nuevo' THEN 1 ELSE 0 END) nuevos, sum(CASE WHEN tipo='retenido' THEN 1 ELSE 0 END) retenidos, sum(CASE WHEN tipo='reactivado' THEN 1 ELSE 0 END) reactivados, (SELECT count(*) FROM a ap WHERE ap.k=per.k+1) activos_ant FROM per WHERE k<=4 GROUP BY k ORDER BY k"

SQL_COH = "WITH c AS (SELECT TRIM(FC_CODIGO) k, max(FC_DESCRIPCION) nom FROM Sclientes GROUP BY 1), h AS (SELECT o.FTI_AUTOINCREMENT id, TRIM(o.FTI_RESPONSABLE) cli, CASE WHEN o.FTI_TIPO=12 THEN -1 ELSE 1 END s, o.FTI_TIPO t, o.FTI_FECHAEMISION::DATE f, coalesce(o.FTI_DESCUENTO1MONTO,0) dsc FROM SOperacionInv o JOIN c ON c.k=TRIM(o.FTI_RESPONSABLE) WHERE o.FTI_STATUS=1 AND o.FTI_TIPO IN (11,12) AND TRIM(o.FTI_RESPONSABLE) NOT IN ('00001','19721','18150','08019024589432','00229','00230','00265','01096','18436','00011') AND upper(c.nom) NOT LIKE '%CONSUMIDOR%'), l AS (SELECT d.FDI_OPERACION_AUTOINCREMENT id, d.FDI_CANTIDAD q, d.FDI_PRECIOCONDESCUENTO p, coalesce(d.FDI_COSTO,0) costo, sum(d.FDI_CANTIDAD*d.FDI_PRECIOCONDESCUENTO) OVER (PARTITION BY d.FDI_OPERACION_AUTOINCREMENT) bruto FROM SDetalleVenta d WHERE d.FDI_TIPOOPERACION IN (11,12)), x AS (SELECT h.cli, h.f, h.t, h.s*(l.q*l.p - CASE WHEN l.bruto<>0 THEN h.dsc*(l.q*l.p)/l.bruto ELSE 0 END) v, h.s*l.q*l.costo co FROM h JOIN l USING(id)), pr AS (SELECT cli, min(f) pri FROM h WHERE t=11 GROUP BY 1), cv AS (SELECT x.cli, pr.pri, count(DISTINCT CASE WHEN x.t=11 AND x.f < pr.pri + INTERVAL 12 MONTH THEN x.f END) vis12, count(DISTINCT CASE WHEN x.t=11 AND x.f < pr.pri + INTERVAL 24 MONTH THEN x.f END) vis24, count(DISTINCT CASE WHEN x.t=11 AND x.f < pr.pri + INTERVAL 36 MONTH THEN x.f END) vis36, sum(CASE WHEN x.f < pr.pri + INTERVAL 1 DAY THEN v-co ELSE 0 END) m0, sum(CASE WHEN x.f < pr.pri + INTERVAL 12 MONTH THEN v-co ELSE 0 END) m12, sum(CASE WHEN x.f < pr.pri + INTERVAL 24 MONTH THEN v ELSE 0 END) v24, sum(CASE WHEN x.f < pr.pri + INTERVAL 24 MONTH THEN v-co ELSE 0 END) m24, sum(CASE WHEN x.f < pr.pri + INTERVAL 36 MONTH THEN v-co ELSE 0 END) m36 FROM x JOIN pr USING(cli) GROUP BY 1,2) SELECT year(pri) cohorte, count(*) clientes, round(100*avg(CASE WHEN pri <= current_date - INTERVAL 12 MONTH THEN (vis12>=2)::INT END),1) rec12, round(100*avg(CASE WHEN pri <= current_date - INTERVAL 24 MONTH THEN (vis24>=2)::INT END),1) rec24, round(100*avg(CASE WHEN pri <= current_date - INTERVAL 36 MONTH THEN (vis36>=2)::INT END),1) rec36, round(avg(m0)) m0, round(avg(CASE WHEN pri <= current_date - INTERVAL 12 MONTH THEN m12 END)) m12, round(avg(CASE WHEN pri <= current_date - INTERVAL 24 MONTH THEN v24 END)) v24, round(avg(CASE WHEN pri <= current_date - INTERVAL 24 MONTH THEN m24 END)) m24, round(avg(CASE WHEN pri <= current_date - INTERVAL 36 MONTH THEN m36 END)) m36 FROM cv WHERE year(pri)>=2021 GROUP BY 1 ORDER BY 1"

CONSULTAS_KPI = [("f", SQL_LLENADO, True), ("m", SQL_MEZCLA, False), ("n", SQL_NUEVOS, False), ("r", SQL_RET, False), ("c", SQL_COH, False)]
ESTADO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sync_leads_estado.json")


def _valor(v):
    if isinstance(v, decimal.Decimal):
        return float(v)
    if isinstance(v, (_dt.datetime, _dt.date)):
        return v.isoformat()[:10] if isinstance(v, _dt.date) and not isinstance(v, _dt.datetime) else v.isoformat()
    return v


def _tabla(resultado):
    if isinstance(resultado, dict):
        cols, filas = resultado["columnas"], resultado["filas"]
    else:
        cols, filas = resultado
    return {"columnas": list(cols), "filas": [[_valor(v) for v in f] for f in filas]}


def _filas(t):
    return [dict(zip(t["columnas"], f)) for f in t["filas"]]


def armar_copia(consultar, log=print):
    """Consulta A2 y arma la copia (mismo formato que guarda la app de leads)."""
    t0 = time.time()
    c = _tabla(consultar(SQL_CLIENTES))
    h = _tabla(consultar(SQL_HECHOS))
    v = _tabla(consultar(SQL_VEND))
    dat, errores = {}, []
    for clave, sql, una in CONSULTAS_KPI:
        try:
            filas = _filas(_tabla(consultar(sql)))
            dat[clave] = filas[0] if una else filas
        except Exception as e:  # un indicador que falle no detiene el envío
            errores.append(f"{clave}: {e}")
    dat["kerr"] = " ".join(errores)
    log(f"[leads] A2 leído en {time.time() - t0:.1f} s: {len(c['filas'])} clientes, {len(h['filas'])} filas de resumen")
    return {"v": 1, "at": _dt.datetime.now(_dt.timezone.utc).isoformat(), "c": c, "h": h, "vend": v, "dat": dat}


def enviar_copia(copia, url_app, token, timeout=120):
    texto = json.dumps(copia, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    datos = base64.b64encode(gzip.compress(texto, 9)).decode("ascii")
    cuerpo = json.dumps({"at": copia["at"], "enc": "gz", "datos": datos,
                         "clientes": len(copia["c"]["filas"]), "hechos": len(copia["h"]["filas"])}).encode("utf-8")
    req = urllib.request.Request(url_app.rstrip("/") + "/api/leads-sync", data=cuerpo, method="POST",
                                 headers={"content-type": "application/json", "authorization": "Bearer " + token})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8")), len(datos)


def _leer_estado():
    try:
        with open(ESTADO, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def enviar_leads_si_toca(consultar, url_app, token, log=print, cada_horas=2, desde=7, hasta=21, forzar=False):
    """Envía si pasaron `cada_horas` desde el último envío y estamos en horario. Devuelve True si envió."""
    ahora = _dt.datetime.now()
    est = _leer_estado()
    ultimo = est.get("ultimo_ok")
    if not forzar:
        if not (desde <= ahora.hour < hasta):
            return False
        if ultimo and (ahora - _dt.datetime.fromisoformat(ultimo)).total_seconds() < cada_horas * 3600:
            return False
    try:
        copia = armar_copia(consultar, log)
        resp, largo = enviar_copia(copia, url_app, token)
        if not resp.get("ok"):
            raise RuntimeError(resp.get("error") or resp)
        est.update({"ultimo_ok": ahora.isoformat(timespec="seconds"), "clientes": len(copia["c"]["filas"]),
                    "hechos": len(copia["h"]["filas"]), "bytes": largo, "error": None})
        log(f"[leads] copia enviada a la app ({largo:,} bytes)")
        return True
    except Exception as e:
        est.update({"ultimo_error": ahora.isoformat(timespec="seconds"), "error": str(e)[:500]})
        log(f"[leads] no se pudo enviar: {e}")
        return False
    finally:
        with open(ESTADO, "w", encoding="utf-8") as f:
            json.dump(est, f, ensure_ascii=False, indent=1)
