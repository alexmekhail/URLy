namespace UrlShortener.Services;

public interface ISlugGenerator
{
    string GenerateCandidate();
}

public class SlugGenerator : ISlugGenerator
{
    private const string Chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    private const int SlugLength = 6;

    public string GenerateCandidate()
    {
        string slug;
        do
        {
            slug = GenerateSlug();
        } while (ReservedAliases.IsReserved(slug));

        return slug;
    }

    // public so unit tests can call it directly
    public static string GenerateSlug()
    {
        return new string(Enumerable.Range(0, SlugLength)
            .Select(_ => Chars[Random.Shared.Next(Chars.Length)])
            .ToArray());
    }
}
