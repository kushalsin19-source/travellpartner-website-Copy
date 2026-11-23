export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({
        success: true,
        message: "Travellpartner API is running"
      });
    }

    return Response.json({
      success: true,
      message: "Travellpartner Admin API"
    });
  }
};
