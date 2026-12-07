from threading import Event
import webbrowser
import studio

if __name__=="__main__":
    server=studio.start()
    url=f"http://127.0.0.1:{server.server_port}/"
    print(f"STRATA / Asset Garage\n{url}\nFrames: {len(studio.INDEX)}",flush=True)
    webbrowser.open(url)
    try:Event().wait()
    except KeyboardInterrupt:pass
    finally:server.shutdown();server.server_close()
