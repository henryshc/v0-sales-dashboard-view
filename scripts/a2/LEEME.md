# Envío de leads desde el servidor de A2

`enviar_leads.py` manda a la app principal la copia de clientes de A2 para el módulo **Leads**
(clientes con LTV, resumen de ventas mes × cliente × vendedor, vendedores e indicadores).
Solo lee A2. Usa el mismo token que el sincronizador (`A2_SYNC_TOKEN`).

## Instalar en el servidor (C:\a2-mcp\a2-mcp)
1. Copiar `enviar_leads.py` junto a `sincronizar_app.py`.
2. En `sincronizar_app.py`, después del envío normal de ventas, agregar:
   ```python
   from enviar_leads import enviar_leads_si_toca
   enviar_leads_si_toca(consultar, URL_APP, TOKEN, log=log)
   ```
   donde `consultar(sql)` es la función que ya consulta A2 y devuelve `(columnas, filas)`.
3. Envía cada 2 horas entre 7:00 y 21:00. El estado queda en `sync_leads_estado.json`.

## Cambiar las consultas
Las consultas salen de `leads/app.html` (la misma app de leads). Si cambian allí, regenerar
`enviar_leads.py` para que el servidor y la app calculen igual.
