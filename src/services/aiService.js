const { GoogleGenerativeAI } = require("@google/generative-ai");

const guessMediaTitle = async (prompt, type) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured in backend/.env");

  const genAI = new GoogleGenerativeAI(apiKey);
  const systemPrompt = `You are an expert media identifier. The user will provide a vague description of a ${type} (movie, tv show, book, or song).
Your ONLY job is to guess the exact title of the media. 
You MUST respond with a valid JSON object strictly in this format: { "title": "Exact Name", "year": "YYYY" }. 
If you are unsure of the year, just return an empty string for the year.
Do not include any conversational text, markdown code blocks, or markdown formatting.`;

  const modelsToTry = ["gemini-3.5-flash", "gemini-2.5-flash", "gemini-flash-latest"];
  let lastError = null;

  for (const modelName of modelsToTry) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: { responseMimeType: "application/json" }
      });

      const result = await model.generateContent(`${systemPrompt}\n\nUser Description: ${prompt}`);
      const responseText = result.response.text().trim();
      
      // Strip markdown formatting if the LLM accidentally includes it
      let cleanJson = responseText;
      if (cleanJson.startsWith("```json")) {
        cleanJson = cleanJson.replace(/^```json/, "").replace(/```$/, "").trim();
      } else if (cleanJson.startsWith("```")) {
        cleanJson = cleanJson.replace(/^```/, "").replace(/```$/, "").trim();
      }
      
      return JSON.parse(cleanJson);
    } catch (error) {
      console.error(`AI Service Error with model ${modelName}:`, error.message);
      lastError = error;
      // Continue to the next model in the list
    }
  }

  throw new Error("Failed to process AI guess after trying all models. Last Error: " + (lastError?.message || "Unknown error"));
};

module.exports = { guessMediaTitle };
