# STRATA: start the Unreal MCP server automatically a few seconds after the editor opens,
# so Claude can reconnect without typing ModelContextProtocol.StartServer each time.
import unreal

_state = {"t": 0.0, "handle": None}

def _tick(dt):
    _state["t"] += dt
    if _state["t"] < 6.0:
        return
    unreal.unregister_slate_post_tick_callback(_state["handle"])
    try:
        unreal.SystemLibrary.execute_console_command(None, "ModelContextProtocol.StartServer")
        unreal.log("[STRATA] MCP server start requested")
    except Exception as e:
        unreal.log_warning("[STRATA] MCP auto-start failed: %s" % e)

_state["handle"] = unreal.register_slate_post_tick_callback(_tick)
