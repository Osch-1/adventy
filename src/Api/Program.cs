using System.Globalization;
using Microsoft.AspNetCore.Routing;

var builder = WebApplication.CreateBuilder( args );

builder.Services.AddControllers();
builder.Services.AddOpenApi();
builder.Services.AddSingleton<TimeProvider>( TimeProvider.System );
builder.Services.AddSingleton(new Api.DecorationCatalog(Path.Combine(AppContext.BaseDirectory, "DecorationAssets")));

var app = builder.Build();

// Configure the HTTP request pipeline.
if ( app.Environment.IsDevelopment() )
{
    app.MapOpenApi();
}

// Map API controllers first
app.MapControllers();

// Serve static files from wwwroot (React build output)
app.UseStaticFiles();

var indexFile = app.Environment.WebRootFileProvider.GetFileInfo( "index.html" );
if ( indexFile.Exists )
{
    using var reader = new StreamReader( indexFile.CreateReadStream() );
    string index = await reader.ReadToEndAsync();
    var timeProvider = app.Services.GetRequiredService<TimeProvider>();
    string[] pageMethods = [HttpMethods.Get, HttpMethods.Head];

    Task ServeCalendar( HttpContext context )
    {
        string utc = timeProvider.GetUtcNow().ToUnixTimeMilliseconds().ToString( CultureInfo.InvariantCulture );
        context.Response.Headers.CacheControl = "no-store";
        context.Response.ContentType = "text/html; charset=utf-8";
        return context.Response.WriteAsync(
            index.Replace( "__ADVENTY_SERVER_TIME__", utc, StringComparison.Ordinal ), context.RequestAborted );
    }

    app.MapMethods( "/index.html", pageMethods, ServeCalendar );
    app.MapFallback( ServeCalendar ).WithMetadata( new HttpMethodMetadata( pageMethods ) );
}
else
{
    app.MapFallbackToFile( "index.html" );
}

app.Run();
