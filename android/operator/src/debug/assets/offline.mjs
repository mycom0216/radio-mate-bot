// 계측 테스트 전용이다. 네트워크로 전달하는 경로가 없다.
globalThis.fetch = async (url, init = {}) => {
  if (!String(url).endsWith('/v1/live/events')) return new Response(null, {status:404});
  const stream = new ReadableStream({start(controller) {
    init.signal.addEventListener('abort', () => controller.close(), {once:true});
    controller.enqueue(new TextEncoder().encode(': local\n\n'));
  }});
  return new Response(stream, {headers:{'Content-Type':'text/event-stream'}});
};
